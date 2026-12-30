import { ChevronRight, CirclePlay, Download, History, Keyboard } from 'lucide-react'
import type { Prefs } from './api'
import { Popover, type Anchor } from './ui'
import { duration } from './Walkthrough'
import { tr } from './language'

function Switch({ on, label, change }: { on: boolean; label: string; change: (on: boolean) => void }) {
  return (
    <div className="setting">
      <span>{label}</span>
      <button role="switch" aria-checked={on} aria-label={label} className={'toggle' + (on ? ' on' : '')} onClick={() => change(!on)}><i /></button>
    </div>
  )
}

/** One of a few. */
function Options<T extends string>({ label, value, options, change }: {
  label: string
  value: T
  options: [T, string][]
  change: (value: T) => void
}) {
  return (
    <div className="options" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button key={id} className={id === value ? 'on' : ''} aria-pressed={id === value} onClick={() => change(id)}>{name}</button>
      ))}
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
    <Popover anchor={anchor} close={close} label={tr('Settings')} className="settings">
      <Options label={tr('Appearance')} value={prefs.theme} change={(theme) => pref({ theme })}
        options={[['dark', tr('Dark')], ['light', tr('Light')], ['system', tr('System')]]} />
      <Options label={tr('Language')} value={prefs.language} change={(language) => pref({ language })}
        options={[['en', 'English'], ['zh', '中文']]} />
      <Switch label={tr('Show Today')} on={prefs.today} change={(today) => pref({ today })} />
      <Switch label={tr('Show Calendar')} on={prefs.calendar} change={(calendar) => pref({ calendar })} />
      <div className="menu-rule" />
      <button className="menu-item" onClick={shortcuts}><Keyboard size={15} />{tr('Keyboard shortcuts')}<ChevronRight className="end" size={14} /></button>
      <button className="menu-item" onClick={walkthrough}><CirclePlay size={15} />{tr('Walkthrough')}<span className="end">{duration()}</span></button>
      {window.fold && <>
        <button className="menu-item" onClick={exportCopy}><Download size={15} />{tr('Export a copy…')}</button>
        <button className="menu-item" onClick={backups}><History size={15} />{tr('Restore backup…')}</button>
      </>}
    </Popover>
  )
}
