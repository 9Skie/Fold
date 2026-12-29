import { parentPort, workerData } from 'node:worker_threads'
import { Library } from './library'
import type { Request } from './storage-client'

const storage = new Library(workerData)
parentPort!.on('message', ({ id, action, args }: Request) => {
  try {
    const value = Reflect.apply(storage[action], storage, args)
    parentPort!.postMessage({ id, reply: { ok: true, value } })
  } catch (error) {
    parentPort!.postMessage({ id, reply: { ok: false, error: error instanceof Error ? error.message : String(error) } })
  }
})
