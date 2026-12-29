import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { attachmentUrl, rewriteAttachmentLinks } from '../src/asset-links'
import type { Data } from '../src/model'
import { validate } from '../src/validate'
import { assertFiles, directory, regular, stamp, storedName, writeAtomic } from './library-files'

const safeTitle = (title: string) =>
  title.replace(/[\/\\:*?"<>|\u0000-\u001F]/g, '-').trim().slice(0, 45) || 'Note'
const copyFlags = fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE

/** Only publish an export after the JSON, Markdown and every attachment have succeeded. */
export function exportLibrary(destination: string, data: Data, files: string) {
  validate(data)
  assertFiles(files, data)
  const folder = path.join(destination, 'Fold ' + stamp())
  const staging = path.join(destination, '.fold-export-' + randomUUID())
  fs.mkdirSync(staging, { mode: 0o700 })
  try {
    const notes = directory(path.join(staging, 'Notes'))
    const assets = directory(path.join(staging, 'Attachments'))
    for (const task of data.tasks) {
      let text = '# ' + (task.title || 'Untitled') + '\n\n' + task.body
      const links = new Map<string, string>()
      for (const a of task.attachments) {
        const filename = storedName(a)
        fs.copyFileSync(path.join(files, filename), path.join(assets, filename), copyFlags)
        const target = attachmentUrl(a)
        if (!text.includes(target)) text += '\n\n[' + a.name + '](' + target + ')'
        links.set(a.id, '../Attachments/' + filename)
      }
      const note = safeTitle(task.title) + ' - ' + task.id + '.md'
      writeAtomic(path.join(notes, note), rewriteAttachmentLinks(text, links) + '\n')
    }
    writeAtomic(path.join(staging, 'Fold.json'), JSON.stringify(data, null, 2))
    if (fs.existsSync(folder)) throw new Error('An export with that name already exists. Try again.')
    fs.renameSync(staging, folder)
    return folder
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true })
    throw error
  }
}

export function readCopy(filename: string, files = path.join(path.dirname(filename), 'Attachments')) {
  const data = validate(JSON.parse(fs.readFileSync(regular(filename), 'utf8')))
  assertFiles(files, data)
  return data
}

/** Copy only from the Attachments folder next to the chosen JSON. Keep existing
 * files intact for the pre-restore backup even if an export reuses their IDs.
 */
export function importFiles(data: Data, filename: string, destination: string, commit: () => void) {
  const source = path.join(path.dirname(filename), 'Attachments')
  const staged: string[] = []
  try {
    for (const task of data.tasks) {
      const links = new Map<string, string>()
      for (const file of task.attachments) {
        const src = regular(path.join(source, storedName(file)))
        if (fs.lstatSync(path.join(destination, storedName(file)), { throwIfNoEntry: false })) {
          const old = file.id
          file.id = randomUUID()
          links.set(old, attachmentUrl(file))
        }
        const target = path.join(destination, storedName(file))
        fs.copyFileSync(src, target, copyFlags)
        staged.push(target)
        if (fs.statSync(target).size !== file.size) throw new Error('Incomplete file ' + file.name)
      }
      task.body = rewriteAttachmentLinks(task.body, links)
    }
    validate(data)
    commit()
  } catch (error) {
    for (const target of staged) fs.rmSync(target, { force: true })
    throw error
  }
  return data
}
