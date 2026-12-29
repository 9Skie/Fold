import fs from 'node:fs'
import path from 'node:path'

// Only these two folders and files from the preflighted plan can participate.
const folders = ['Backups', 'Attachments'] as const
export type PurgePlan = Record<(typeof folders)[number], string[]>
const stage = '.fold-purge'
const pending = 'next.json'
const marker = 'Fold-purge-v1'
const warning = 'Trash emptied. Fold will retry removing temporary files next time it opens.'

function directory(folder: string) {
  if (!fs.lstatSync(folder).isDirectory()) throw new Error('Expected a Fold library folder.')
}

function stagedFiles(folder: string) {
  if (!fs.existsSync(folder)) return []
  directory(folder)
  return fs.readdirSync(folder).map((name) => {
    const file = path.join(folder, name)
    if (!fs.lstatSync(file).isFile()) throw new Error('Unexpected item in the temporary Trash folder.')
    return { name, file }
  })
}

/** next.json is renamed onto Fold.json as the single commit point. Until then
 * every move is reversible. Afterwards, only private temporary copies remain.
 * Both sides can be interrupted and resumed without overwriting live files.
 */
export function recoverPurge(root: string) {
  const temp = path.join(root, stage)
  if (!fs.existsSync(temp)) return null
  directory(temp)
  const owner = path.join(temp, marker)
  if (!fs.lstatSync(owner, { throwIfNoEntry: false })?.isFile()) {
    // Creation or removal stopped at an empty directory. Leave anything else alone.
    fs.rmdirSync(temp)
    return null
  }
  const next = path.join(temp, pending)
  const rollback = !!fs.lstatSync(next, { throwIfNoEntry: false })
  try {
    for (const name of folders) {
      const source = path.join(temp, name)
      const home = path.join(root, name)
      directory(home)
      for (const { name, file } of stagedFiles(source)) {
        if (rollback) {
          const original = path.join(home, name)
          if (fs.lstatSync(original, { throwIfNoEntry: false }))
            throw new Error('Cannot restore ' + name + ' because another file has taken its place.')
          fs.renameSync(file, original)
        } else fs.unlinkSync(file)
      }
      if (fs.existsSync(source)) fs.rmdirSync(source)
    }
    if (rollback) fs.unlinkSync(next)
    fs.unlinkSync(owner)
    fs.rmdirSync(temp)
    return null
  } catch (error) {
    if (rollback) throw error
    // The new library is already on disk. The renderer must publish it too.
    return warning
  }
}

export function commitPurge(root: string, json: string, plan: PurgePlan) {
  const temp = path.join(root, stage)
  const next = path.join(temp, pending)
  fs.mkdirSync(temp, { mode: 0o700 })
  try {
    fs.writeFileSync(path.join(temp, marker), '', { mode: 0o600, flag: 'wx' })
    fs.writeFileSync(next, json, { mode: 0o600, flag: 'wx', flush: true })
    for (const name of folders) {
      const source = path.join(root, name)
      const target = path.join(temp, name)
      directory(source)
      fs.mkdirSync(target, { mode: 0o700 })
      for (const file of plan[name]) {
        const original = path.join(source, file)
        if (path.basename(file) !== file || !fs.lstatSync(original).isFile())
          throw new Error('Expected a regular file in ' + name + '.')
        fs.renameSync(original, path.join(target, file))
      }
    }
    fs.renameSync(next, path.join(root, 'Fold.json'))
  } catch (error) {
    recoverPurge(root)
    throw error
  }
  try {
    return recoverPurge(root)
  } catch {
    // Even a failure inspecting the staging directory is now a cleanup issue.
    return warning
  }
}
