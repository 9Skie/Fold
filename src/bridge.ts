import type { Bindings } from './shortcuts'
import type { Changes } from './changes'
import { type Language } from './language'
import type { Attachment, Data } from './model'

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }
export type FileUpload = { name: string; type: string; bytes: Uint8Array }
export interface Backup { name: string; time: number; size: number; source?: string }
export interface BackupPreview { lists: string[]; tasks: number; attachments: number; token: string }
export interface Bridge {
  saveChanges(changes: Changes): Promise<void>
  checkpoint(): Result<void>
  backups(): Promise<Backup[]>
  chooseBackup(): Promise<Backup | null>
  previewBackup(name: string): Promise<BackupPreview>
  restoreBackup(name: string, token: string): Result<Data>
  copyFile(id: string): Promise<Attachment>
  load(): Result<Data | null>
  save(data: Data, purge: boolean): Result<string | null>
  storeFile(file: FileUpload): Promise<Attachment>
  discardUpload(id: string): Promise<void>
  openFile(id: string): Promise<void>
  reveal(): Promise<void>
  exportLibrary(data: Data): Promise<boolean>
  /** The window behind the page, seen while resizing. */
  background(color: string): void
  /** The menu bar shows the same shortcuts, in the same language. */
  setMenu(keys: Bindings, language: Language): void
  recording(active: boolean): void
  onCommand(listener: (action: string) => void): () => void
}
declare global {
  interface Window {
    fold?: Bridge
  }
}
