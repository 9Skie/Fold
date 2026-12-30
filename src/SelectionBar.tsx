import { useState } from 'react'
import { CalendarDays, Check, Copy, FolderInput, RotateCcw, Trash2, X } from 'lucide-react'
import { useApi } from './api'
import { locale, tr } from './language'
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
      <div className="selection-bar" role="toolbar" aria-label={tr('Selected tasks')}>
        <strong className="tnum">{tr('{n} selected', { n: count })}</strong>
        <button className="btn" onClick={selection.toggle}><Toggle />{tr(selection.reopen ? 'Reopen' : 'Complete')}</button>
        <button className="btn" aria-expanded={open?.menu === 'date'}
          onClick={(e) => setOpen(open?.menu === 'date' ? undefined : { menu: 'date', anchor: e.currentTarget })}>
          <CalendarDays />{tr('Date')}
        </button>
        <button className="btn" aria-expanded={open?.menu === 'move'}
          onClick={(e) => setOpen(open?.menu === 'move' ? undefined : { menu: 'move', anchor: e.currentTarget })}>
          <FolderInput />{tr('Move')}
        </button>
        <button className="btn" disabled={selection.copying} onClick={() => void selection.duplicate()}><Copy />{tr('Duplicate')}</button>
        <button className="btn" onClick={selection.remove}><Trash2 />{tr('Delete')}</button>
        <button className="icon" aria-label={tr('Clear selection')} title={tr('Clear selection') + '  Esc'} onClick={selection.clear}><X /></button>
      </div>
      {open?.menu === 'move' && <Popover className="menu" label={tr('Move to')} anchor={open.anchor} close={close}>
        <MoveTargets move={(to) => { close(); selection.move(to) }} />
      </Popover>}
      {open?.menu === 'date' && <Popover className="menu batch-dates" label={tr('Reschedule')} anchor={open.anchor} close={close}>
        <button className="menu-item" onClick={() => schedule(today)}>{tr('Today')}</button>
        <form onSubmit={(e) => { e.preventDefault(); if (date) schedule(date) }}>
          <input aria-label={tr('Start date')} lang={locale()} type="date" min="0001-01-01" max="9999-12-31" required value={date} onChange={(e) => setDate(e.target.value)} />
          <button className="btn solid" disabled={!date}>{tr('Apply')}</button>
        </form>
        <button className="menu-item" onClick={() => schedule(null)}>{tr('Remove dates')}</button>
      </Popover>}
    </>
  )
}
