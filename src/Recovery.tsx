import { useState } from 'react'
import type { Data } from './model'
import { Backups } from './Backups'
import { unwrap } from './persistence'

export function Recovery({ error, openLibrary }: { error: unknown; openLibrary: (data: Data) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <main className="trouble">
      <h1>Couldn’t open your library</h1>
      <p>{(error as Error).message}</p>
      <p>Your files are still here. Try a previous backup or check the library folder.</p>
      {window.fold && <>
        <button className="btn solid" onClick={() => setOpen(true)}>Restore backup…</button>
        <button className="btn" onClick={() => window.fold?.reveal()}>Open library folder</button>
        {open && <Backups recovery close={() => setOpen(false)} restore={(name, token) => {
          openLibrary(unwrap(window.fold!.restoreBackup(name, token)))
        }} />}
      </>}
    </main>
  )
}
