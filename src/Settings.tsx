import { ChevronRight, CirclePlay, Download, History, Keyboard } from 'lucide-react'
import type { Prefs } from './api'
import { Popover, type Anchor } from './ui'
import { duration } from './Walkthrough'

function Switch({ on, label, change }: { on: boolean; label: string; change: (on: boolean) => void }) {
  return (
    <div className="setting">
      <span>{label}</span>
      <button role="switch" aria-checked={on} aria-label={label} className={'toggle' + (on ? ' on' : '')} onClick={() => change(!on)}><i /></button>
    </div>
  )
}

export function Settings({ anchor, prefs, pref, close, shortcuts, walkthrough, exportCopy, backups }: {
  shortcuts: () => void
  walkthrough: () => void
  backups: () => void
  exportCopy: () => void
  anchor: Anchor
  prefs: Prefs
  pref: (patch: Partial<Prefs>) => void
  close: () => void
}) {
  return (
    <Popover anchor={anchor} close={close} label="Settings" className="settings">
      <div className="options" role="group" aria-label="Appearance">
        {(['dark', 'light', 'system'] as const).map((t) => (
          <button key={t} className={prefs.theme === t ? 'on' : ''} aria-pressed={prefs.theme === t} onClick={() => pref({ theme: t })}>
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      <Switch label="Show Today" on={prefs.today} change={(today) => pref({ today })} />
      <Switch label="Show Calendar" on={prefs.calendar} change={(calendar) => pref({ calendar })} />
      <div className="menu-rule" />
      <button className="menu-item" onClick={shortcuts}><Keyboard size={15} />Keyboard shortcuts<ChevronRight className="end" size={14} /></button>
      <button className="menu-item" onClick={walkthrough}><CirclePlay size={15} />Walkthrough<span className="end">{duration}</span></button>
      {window.fold && <>
        <button className="menu-item" onClick={exportCopy}><Download size={15} />Export a copy…</button>
        <button className="menu-item" onClick={backups}><History size={15} />Restore backup…</button>
      </>}
    </Popover>
  )
}
