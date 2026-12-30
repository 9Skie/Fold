import { useState } from 'react'
import type { Data } from './model'
import { Backups } from './Backups'
import { explain, tr } from './language'
import { unwrap } from './persistence'
import { useShortcuts } from './ShortcutSettings'
import { savedPrefs } from './usePreferences'

export function Recovery({ error, openLibrary }: { error: unknown; openLibrary: (data: Data) => void }) {
  const [open, setOpen] = useState(false)
  // The menu bar is in your language here too.
  useShortcuts(savedPrefs().language)
  return (
    <main className="trouble">
      <h1>{tr('Couldn’t open your library')}</h1>
      <p>{explain(error)}</p>
      <p>{tr('Your files are still here. Try a previous backup or check the library folder.')}</p>
      {window.fold && <>
        <button className="btn solid" onClick={() => setOpen(true)}>{tr('Restore backup…')}</button>
        <button className="btn" onClick={() => window.fold?.reveal()}>{tr('Open library folder')}</button>
        {open && <Backups recovery close={() => setOpen(false)} restore={(name, token) => {
          openLibrary(unwrap(window.fold!.restoreBackup(name, token)))
        }} />}
      </>}
    </main>
  )
}
