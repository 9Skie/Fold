import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, History, X } from 'lucide-react'
import type { Backup, BackupPreview } from './bridge'
import { explain, locale, someTasks, tr } from './language'
import { Modal } from './ui'
import './settings.css'

const when = (copy: Backup) => new Date(copy.time).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'medium' })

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
        if (active) setError(explain(e))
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
    } catch (e) { setError(explain(e)) }
  }
  const apply = () => {
    if (!selected || !preview) return
    try { restore(selected.name, preview.token) }
    catch (e) { setError(explain(e)) }
  }
  return (
    <Modal title={tr('Restore backup')} close={close} className="preferences backups">
      <header>
        {selected && <button className="icon" aria-label={tr('All backups')} onClick={() => choose()}><ChevronLeft size={15} /></button>}
        <h2>{tr(selected ? 'Restore this backup?' : 'Restore backup')}</h2>
        <button className="icon" aria-label={tr('Close backups')} onClick={close}><X size={16} /></button>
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
        {!selected && !copies?.length && !error && <p>{tr(copies ? 'No backups yet. Fold keeps up to 24 previous versions as you work.' : 'Looking for backups…')}</p>}
        {selected && (
          <div className="preview">
            <strong>{when(selected)}</strong>
            {selected.source && <p>{selected.source}</p>}
            {preview ? (
              <>
                <div className="stats">{[
                  someTasks(preview.tasks),
                  tr(preview.lists.length === 1 ? '1 list' : '{n} lists', { n: preview.lists.length.toLocaleString() }),
                  tr(preview.attachments === 1 ? '1 attachment' : '{n} attachments', { n: preview.attachments.toLocaleString() }),
                ].join(' · ')}</div>
                <p>{[tr('Inbox'), ...preview.lists].join(' · ')}</p>
                <p>{tr(recovery
                  ? 'This replaces all lists, tasks, notes and Trash, and clears Undo. The unreadable files will be preserved in your library folder.'
                  : 'This replaces all lists, tasks, notes and Trash, and clears Undo. Fold will save a backup of your current library first.')}</p>
              </>
            ) : !error && <p>{tr('Checking tasks and attachments…')}</p>}
          </div>
        )}
      </div>
      <footer>
        {!selected && <button className="btn" onClick={browse}>{tr('Choose exported library…')}</button>}
        <span />
        <button className="btn" onClick={close}>{tr('Cancel')}</button>
        {selected && <button className="btn solid" disabled={!preview} onClick={apply}>{tr('Restore backup')}</button>}
      </footer>
    </Modal>
  )
}
