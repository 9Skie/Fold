import type { Api } from './api'
import type { Attachment } from './model'
import { insertAttachments } from './note-text'

/** Read one file at a time, then commit all the links and metadata together.
 * The original editor may have closed or changed while the files were read.
 */
export async function attachFiles(
  api: Pick<Api, 'live' | 'edit'>,
  id: string,
  body: string,
  pos: number,
  files: File[],
  apply: (change: { from: number; insert: string; text: string }) => void,
) {
  if (!files.length) return
  const bridge = window.fold
  if (!bridge) throw new Error('Files can be added in the desktop app.')
  if (files.some((f) => f.size > 100 * 1024 * 1024)) throw new Error('Files can be up to 100 MB each.')
  const epoch = api.live.epoch
  const target = () => {
    if (epoch !== api.live.epoch) throw new Error('Couldn’t attach files. The library was replaced.')
    const task = api.live.task(id)
    if (!task || task.deletedAt) throw new Error('Couldn’t attach files. The task is in Trash or has been removed.')
    return task
  }
  const saved: Attachment[] = []
  let committed = false
  try {
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      target()
      saved.push(await bridge.storeFile({ name: file.name || 'image.png', type: file.type, bytes }))
    }
    const text = target().body
    const { from, insert, body: next } = insertAttachments(text, text === body ? pos : text.length, saved)
    committed = api.edit((d) => {
      const task = d.tasks.find((t) => t.id === id)!
      task.attachments.push(...saved)
      task.body = next
    })
    // Let the editor position its caret before React receives the changed task.
    if (committed) apply({ from, insert, text })
  } finally {
    if (!committed) await Promise.all(saved.map((file) => bridge.discardUpload(file.id)))
  }
}
