import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { Result } from '../src/bridge'
import type { Library } from './library'

export type Action = keyof Pick<Library,
  'load' | 'save' | 'checkpoint' | 'saveChanges' | 'backups' | 'chooseBackup' | 'inspectBackup' | 'restore' |
  'storeFile' | 'discardUpload' | 'copyFile' | 'asset' | 'exportTo'
>
export interface Request { id: number; action: Action; args: unknown[] }

/** A single owner of the SQLite connection, checkpoints, backups and attachment
 * files. The worker handles requests in order, including the final quit barrier.
 */
export class StorageClient {
  private worker: Worker
  private next = 0
  private waiting = new Map<number, (reply: Result<unknown>) => void>()
  private failed = ''

  constructor(readonly root: string) {
    this.worker = new Worker(path.join(__dirname, 'storage-worker.cjs'), { workerData: root })
    this.worker.on('message', ({ id, reply }: { id: number; reply: Result<unknown> }) => {
      this.waiting.get(id)?.(reply)
      this.waiting.delete(id)
    })
    this.worker.on('error', (err) => this.stop(err instanceof Error ? err.message : String(err)))
    this.worker.on('exit', () => this.stop('Storage stopped. Reopen Fold before editing.'))
  }

  private stop(error: string) {
    this.failed ||= error
    for (const reply of this.waiting.values()) reply({ ok: false, error: this.failed })
    this.waiting.clear()
  }

  call<K extends Action>(action: K, ...args: Parameters<Library[K]>): Promise<ReturnType<Library[K]>> {
    return new Promise((resolve, reject) => {
      if (this.failed) return reject(new Error(this.failed))
      const id = ++this.next
      this.worker.postMessage({ id, action, args } satisfies Request)
      this.waiting.set(id, (reply) => {
        if (reply.ok) resolve(reply.value as ReturnType<Library[K]>)
        else reject(new Error(reply.error))
      })
    })
  }
}
