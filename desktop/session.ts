import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Data } from '../src/model'
import type { Changes } from '../src/changes'
import { validate } from '../src/validate'

const tables = ['lists', 'sections', 'tasks'] as const
const schema = `
  CREATE TABLE ordering (kind TEXT PRIMARY KEY, ids TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE records (kind TEXT, id TEXT, body TEXT NOT NULL, PRIMARY KEY(kind, id)) WITHOUT ROWID;
  PRAGMA user_version = 1;
`
export const sessionFile = (root: string) => path.join(root, 'Fold.session.sqlite')

function regular(file: string) {
  if (!fs.lstatSync(file).isFile()) throw new Error('Expected a regular Fold library file.')
  return file
}

function open(file: string, readOnly = false) {
  const db = new DatabaseSync(regular(file), { readOnly, enableForeignKeyConstraints: true })
  db.exec('PRAGMA busy_timeout = 2000')
  return db
}

function checkVersion(db: DatabaseSync) {
  if (db.prepare('PRAGMA user_version').get()?.user_version !== 1)
    throw new Error('Unknown Fold session format. The previous session has been preserved.')
}

/** The session is a complete transactional library. After a crash it takes
 * precedence over the last clean JSON checkpoint, even if it is unreadable.
 */
export function readStored(root: string, readOnly = false): Data | null {
  const file = sessionFile(root)
  if (!fs.lstatSync(file, { throwIfNoEntry: false })) {
    const json = path.join(root, 'Fold.json')
    if (!fs.lstatSync(json, { throwIfNoEntry: false })) return null
    return validate(JSON.parse(fs.readFileSync(regular(json), 'utf8')))
  }
  const db = open(file, readOnly)
  try {
    // Read rows and order from one snapshot, even if an autosave commits mid-read.
    db.exec('BEGIN')
    checkVersion(db)
    const ordering = db.prepare('SELECT ids FROM ordering WHERE kind = ?')
    const rows = db.prepare('SELECT id, body FROM records WHERE kind = ?')
    const read = (kind: string) => {
      const ids = JSON.parse(String(ordering.get(kind)?.ids))
      const byId = new Map(rows.all(kind).map((row) => [row.id, JSON.parse(String(row.body))]))
      if (!Array.isArray(ids) || ids.length !== byId.size) throw new Error('Incomplete Fold session.')
      return ids.map((id) => {
        const value = byId.get(id)
        if (!value || value.id !== id) throw new Error('Damaged Fold session.')
        return value
      })
    }
    const data = { version: 1, lists: read('lists'), sections: read('sections'), tasks: read('tasks') }
    db.exec('COMMIT')
    return validate(data)
  } finally {
    db.close()
  }
}

// No open database handles while renaming or removing a checkpoint. SQLite's
// rollback journal covers both the row changes and their display order.
export function writeSession(root: string, before: Data, data: Data, changes: Changes) {
  const file = sessionFile(root)
  const fresh = !fs.lstatSync(file, { throwIfNoEntry: false })
  const target = fresh ? file + '.' + randomUUID() + '.tmp' : file
  if (fresh) fs.closeSync(fs.openSync(target, 'wx', 0o600))
  try {
    const db = open(target)
    try {
      db.exec('PRAGMA synchronous = FULL; BEGIN IMMEDIATE')
      if (fresh) db.exec(schema)
      else checkVersion(db)
      const put = db.prepare('INSERT OR REPLACE INTO records(kind, id, body) VALUES (?, ?, ?)')
      const remove = db.prepare('DELETE FROM records WHERE kind = ? AND id = ?')
      const order = db.prepare('INSERT OR REPLACE INTO ordering(kind, ids) VALUES (?, ?)')
      for (const kind of tables) {
        const change = changes[kind]
        if (!change && !fresh) continue
        const ids = fresh ? data[kind].map((row) => row.id) : change?.order
        if (ids) {
          order.run(kind, JSON.stringify(ids))
          if (!fresh) {
            const keep = new Set(ids)
            for (const row of before[kind]) if (!keep.has(row.id)) remove.run(kind, row.id)
          }
        }
        for (const row of fresh ? data[kind] : change!.put) put.run(kind, row.id, JSON.stringify(row))
      }
      db.exec('COMMIT')
    } finally {
      db.close()
    }
    if (fresh) fs.renameSync(target, file)
  } catch (error) {
    if (fresh) fs.rmSync(target, { force: true })
    throw error
  }
}
