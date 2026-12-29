import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Data, Attachment } from '../src/model'
import { validId } from '../src/validate'

export const writeAtomic = (file: string, bytes: string | Uint8Array) => {
  const temp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx', flush: true })
    fs.renameSync(temp, file)
  } catch (e) {
    fs.rmSync(temp, { force: true })
    throw e
  }
}

export function directory(folder: string) {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
  return folder
}
export function regular(file: string) {
  if (!fs.lstatSync(file).isFile()) throw new Error('Expected a regular file.')
  return file
}
export const stamp = () => new Date().toISOString().replaceAll(':', '-')
const ext = (file: string) => /\.[a-z0-9]{1,10}$/i.exec(file)?.[0].toLowerCase() ?? '.bin'
export function storedName(a: Attachment) {
  if (!validId(a.id)) throw new Error('Invalid attachment id.')
  return a.id + ext(a.name)
}
export function assertFiles(folder: string, data: Data) {
  const files = data.tasks.flatMap((t) => t.attachments)
  if (files.length && !fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory())
    throw new Error('Missing Attachments folder. Keep Fold.json and its Attachments folder together.')
  for (const a of files) {
    const stat = fs.lstatSync(path.join(folder, storedName(a)), { throwIfNoEntry: false })
    if (!stat?.isFile()) throw new Error('Missing attachment “' + a.name + '”. Check the Attachments folder and try again.')
    if (stat.size !== a.size) throw new Error('Incorrect attachment size for ' + a.name)
  }
}
