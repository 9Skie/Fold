import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, History, X } from 'lucide-react'
import type { Backup, BackupPreview } from './bridge'
import { Modal } from './ui'
import './settings.css'

const count = (n: number, label: string) => n.toLocaleString() + ' ' + label + (n === 1 ? '' : 's')
const when = (copy: Backup) => new Date(copy.time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
const message = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method .*?: Error: /, '')

export function Backups({ close, restore, recovery = false }: {
  close: () => void
  restore: (name: string, token: string) => void
  recovery?: boolean
}) {
  const [copies, setCopies] = useState<Backup[]>()
  const [selected, setSelected] = useState<Backup>()
  const [preview, setPreview] = useState<BackupPreview>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        if (selected) {
          const info = await window.fold!.previewBackup(selected.name)
          if (active) setPreview(info)
        } else {
          const all = await window.fold!.backups()
          if (active) setCopies(all)
        }
      } catch (e) {
        if (active) setError(message(e))
      }
    }
    void load()
    return () => { active = false }
  }, [selected])
  const choose = (copy?: Backup) => {
    setError('')
    setPreview(undefined)
    setSelected(copy)
  }
  const browse = async () => {
    setError('')
    try {
      const copy = await window.fold!.chooseBackup()
      if (copy) choose(copy)
    } catch (e) { setError(message(e)) }
  }
  const apply = () => {
    if (!selected || !preview) return
    try { restore(selected.name, preview.token) }
    catch (e) { setError(message(e)) }
  }
  return (
    <Modal title="Restore backup" close={close} className="preferences backups">
      <header>
        {selected && <button className="icon" aria-label="All backups" onClick={() => choose()}><ChevronLeft size={15} /></button>}
        <h2>{selected ? 'Restore this backup?' : 'Restore backup'}</h2>
        <button className="icon" aria-label="Close backups" onClick={close}><X size={16} /></button>
      </header>
      <div className="preferences-body">
        {error && <p role="alert">{error}</p>}
        {!selected && copies?.map((copy) => (
          <button className="backup-entry" key={copy.name} title={copy.name} onClick={() => choose(copy)}>
            <History size={16} />
            <span>{when(copy)}</span>
            <small>{Math.max(1, Math.round(copy.size / 1024)).toLocaleString()} KB</small>
            <ChevronRight size={14} />
          </button>
        ))}
        {!selected && !copies?.length && !error && <p>{copies ? 'No backups yet. Fold keeps up to 24 previous versions as you work.' : 'Looking for backups…'}</p>}
        {selected && (
          <div className="preview">
            <strong>{when(selected)}</strong>
            {selected.source && <p>{selected.source}</p>}
            {preview ? (
              <>
                <div className="stats">{count(preview.tasks, 'task')} · {count(preview.lists.length, 'list')} · {count(preview.attachments, 'attachment')}</div>
                <p>{['Inbox', ...preview.lists].join(' · ')}</p>
                <p>This replaces all lists, tasks, notes and Trash, and clears Undo. {
                  recovery ? 'The unreadable files will be preserved in your library folder.' :
                  'Fold will save a backup of your current library first.'
                }</p>
              </>
            ) : !error && <p>Checking tasks and attachments…</p>}
          </div>
        )}
      </div>
      <footer>
        {!selected && <button className="btn" onClick={browse}>Choose exported library…</button>}
        <span />
        <button className="btn" onClick={close}>Cancel</button>
        {selected && <button className="btn solid" disabled={!preview} onClick={apply}>Restore backup</button>}
      </footer>
    </Modal>
  )
}
