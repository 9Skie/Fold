import fs from 'node:fs'
import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import type { Data, Attachment } from '../src/model'
import { applyChanges, type Changes } from '../src/changes'
import { blank, reconcile } from '../src/operations'
import { validate } from '../src/validate'
import { commitPurge, recoverPurge, type PurgePlan } from './purge'
import { readStored, sessionFile, writeSession } from './session'
import { updateTaskFields } from './task-updates'
import type { FileUpload, Backup } from '../src/bridge'
import { directory, regular, stamp, storedName, writeAtomic } from './library-files'
import { exportLibrary, importFiles, readCopy } from './portable'

export class Library {
  readonly file: string
  readonly files: string
  readonly copies: string
  private chosen?: { name: string; file: string }
  private lastSnapshot = 0
  private readOK = false
  private loadAttempted = false
  private pending = new Map<string, Attachment>()
  private current: Data | null = null
  private positions = new Map<string, number>()
  private attachments = new Map<string, Attachment>()
  constructor(readonly root: string) {
    this.file = path.join(directory(root), 'Fold.json')
    this.files = directory(path.join(root, 'Attachments'))
    this.copies = directory(path.join(root, 'Backups'))
  }
  private accept(data: Data) {
    this.current = data
    this.positions = new Map(data.tasks.map((t, i) => [t.id, i]))
    this.attachments.clear()
    for (const task of data.tasks) for (const file of task.attachments) {
      this.attachments.set(file.id, file)
      this.pending.delete(file.id)
    }
  }
  load() {
    this.readOK = false
    this.loadAttempted = true
    recoverPurge(this.root)
    const data = readStored(this.root)
    if (data) {
      reconcile(data)
      this.accept(data)
    } else {
      this.current = null
      this.positions.clear()
      this.attachments.clear()
    }
    this.readOK = true
    return data
  }
  backups() {
    return fs
      .readdirSync(this.copies)
      .filter((name) => /^Fold-\d{4}-[\dT.Z-]+\.json$/.test(name))
      .sort()
      .reverse()
      .map((name) => {
        const s = fs.statSync(regular(path.join(this.copies, name)))
        return { name, time: s.mtimeMs, size: s.size }
      })
  }
  /** The native picker grants access to exactly one export. The page only
   * receives a temporary ID and cannot request arbitrary filesystem paths.
   */
  chooseBackup(file: string): Backup {
    if (path.resolve(file) === this.file) throw new Error('Choose Fold.json inside an exported copy.')
    const stat = fs.statSync(regular(file))
    const name = 'export-' + randomUUID()
    this.chosen = { name, file }
    return { name, time: stat.mtimeMs, size: stat.size, source: path.basename(path.dirname(file)) + '/' + path.basename(file) }
  }
  loadBackup(name: string) {
    const external = this.chosen?.name === name ? this.chosen.file : undefined
    if (!external && !this.backups().some((b) => b.name === name)) throw new Error('Backup not found.')
    const data = external ? readCopy(external) : readCopy(path.join(this.copies, name), this.files)
    reconcile(data)
    return data
  }
  inspectBackup(name: string) {
    const data = this.loadBackup(name)
    return {
      lists: data.lists.filter((l) => !l.deletedAt && l.id !== 'inbox').map((l) => l.title),
      tasks: data.tasks.filter((t) => !t.deletedAt).length,
      attachments: data.tasks.reduce((n, t) => n + t.attachments.length, 0),
      token: this.fingerprint(data),
    }
  }
  private fingerprint(data: Data) {
    return createHash('sha256').update(JSON.stringify(data)).digest('hex')
  }
  restore(name: string, token: string) {
    const next = this.loadBackup(name)
    if (token !== this.fingerprint(next)) throw new Error('The backup changed. Preview it again before restoring.')
    if (!this.loadAttempted) throw new Error('Read the current library before restoring.')
    if (recoverPurge(this.root)) throw new Error('Finish clearing Trash before restoring.')
    const commit = () => {
      if (this.readOK) {
        this.checkpoint()
        this.snapshot()
        writeAtomic(this.file, JSON.stringify(next, null, 2))
      } else {
        this.recoverFromBackup(next)
      }
    }
    if (this.chosen?.name === name) importFiles(next, this.chosen.file, this.files, commit)
    else commit()
    this.chosen = undefined
    this.readOK = true
    this.accept(next)
    return next
  }
  /** Only an explicit, confirmed restore can replace a damaged library. Preserve
   * its original bytes (including a possible interrupted SQLite transaction).
   */
  private recoverFromBackup(next: Data) {
    const rescue = directory(path.join(this.root, 'Recovery-' + stamp() + '-' + randomUUID()))
    const session = sessionFile(this.root)
    const originals = [session, session + '-journal', session + '-wal', session + '-shm']
    for (const file of [this.file, ...originals]) {
      if (!fs.lstatSync(file, { throwIfNoEntry: false })) continue
      fs.copyFileSync(regular(file), path.join(rescue, path.basename(file)), fs.constants.COPYFILE_EXCL)
    }
    writeAtomic(this.file, JSON.stringify(next, null, 2))
    for (const file of originals.toReversed()) fs.rmSync(file, { force: true })
  }
  private snapshot() {
    if (!this.current) return
    let time = Date.now()
    let file: string
    do {
      file = path.join(this.copies, 'Fold-' + new Date(time++).toISOString().replaceAll(':', '-') + '.json')
    } while (fs.existsSync(file))
    writeAtomic(file, JSON.stringify(this.current, null, 2))
    this.lastSnapshot = Date.now()
    for (const b of this.backups().slice(24)) fs.unlinkSync(path.join(this.copies, b.name))
  }
  private backupIfDue(next: Data) {
    if (!this.current) return
    this.lastSnapshot ||= this.backups()[0]?.time ?? 0
    if (Date.now() - this.lastSnapshot > 3600000 || this.current.tasks.length - next.tasks.length > 1)
      this.snapshot()
  }
  saveChanges(changes: Changes) {
    if (!this.readOK) throw new Error('The previous library could not be read.')
    const before = this.current ?? blank()
    const fields = updateTaskFields(before, changes, this.positions)
    const next = fields ?? validate(applyChanges(before, changes))
    this.backupIfDue(next)
    writeSession(this.root, before, next, changes)
    if (fields) this.current = fields
    else this.accept(next)
  }
  /** Keep the session authoritative until its complete JSON replacement is on
   * disk. An interruption between rename and unlink leaves two identical copies.
   */
  checkpoint() {
    const file = sessionFile(this.root)
    if (!this.readOK || !this.current || !fs.existsSync(file)) return
    writeAtomic(this.file, JSON.stringify(this.current, null, 2))
    fs.unlinkSync(file)
  }
  save(data: Data, purge = false) {
    if (!this.readOK) throw new Error('The previous library could not be read. Restore it first.')
    validate(data)
    this.checkpoint()
    const cleanup = recoverPurge(this.root)
    const json = JSON.stringify(data, null, 2)
    let warning: string | null = null
    if (purge) {
      if (cleanup) throw new Error('Couldn’t finish clearing the previous Trash. Check library permissions.')
      const plan = this.planPurge(data)
      warning = commitPurge(this.root, json, plan)
    } else {
      this.backupIfDue(data)
      writeAtomic(this.file, json)
    }
    this.accept(data)
    return warning
  }

  /** Read all backups before moving a single file. A damaged backup is a
   * failed operation, with the original library still intact for a retry.
   */
  private planPurge(data: Data): PurgePlan {
    const plan: PurgePlan = { Backups: [], Attachments: [] }
    const records = (d: Data) => [...d.tasks, ...d.sections, ...d.lists]
    const alive = new Set(records(data).map((t) => t.id))
    const gone = new Set(this.current ? records(this.current).filter((t) => !alive.has(t.id)).map((t) => t.id) : [])
    const retained = new Set(data.tasks.flatMap((t) => t.attachments.map(storedName)))
    const known = new Set(Array.from(this.attachments.values(), storedName))
    for (const b of this.backups()) {
      const file = path.join(this.copies, b.name)
      let snapshot: Data
      try {
        snapshot = validate(JSON.parse(fs.readFileSync(file, 'utf8')))
      } catch {
        throw new Error('Trash unchanged. Couldn’t read backup ' + b.name)
      }
      const remove = records(snapshot).some((t) => gone.has(t.id))
      if (remove) plan.Backups.push(b.name)
      const names = remove ? known : retained
      for (const t of snapshot.tasks) for (const a of t.attachments) names.add(storedName(a))
    }
    for (const a of this.pending.values()) retained.add(storedName(a))
    // A file placed here manually is not an attachment. Also collect orphaned
    // uploads with the UUID names generated by storeFile.
    const upload = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.[a-z0-9]{1,10}$/i
    for (const name of fs.readdirSync(this.files)) {
      if (!retained.has(name) && (known.has(name) || upload.test(name))) plan.Attachments.push(name)
    }
    return plan
  }
  storeFile(file: FileUpload) {
    if (
      !file.name ||
      typeof file.type !== 'string' ||
      !(file.bytes instanceof Uint8Array) ||
      file.bytes.length > 100 * 1024 * 1024
    )
      throw new Error('Choose files up to 100 MB each.')
    const a = { id: randomUUID(), name: path.basename(file.name), type: file.type, size: file.bytes.length }
    writeAtomic(path.join(this.files, storedName(a)), file.bytes)
    this.pending.set(a.id, a)
    return a
  }
  copyFile(id: string) {
    const { file, attachment } = this.asset(id)
    const copy = { ...attachment, id: randomUUID() }
    const destination = path.join(this.files, storedName(copy))
    if (fs.statSync(file).size !== attachment.size) throw new Error('Incomplete attachment ' + attachment.name)
    fs.copyFileSync(file, destination, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE)
    this.pending.set(copy.id, copy)
    return copy
  }
  /** Only a new upload can be rolled back. Saving it removes it from pending. */
  discardUpload(id: string) {
    const upload = this.pending.get(id)
    if (!upload) return
    this.pending.delete(id)
    fs.rmSync(path.join(this.files, storedName(upload)), { force: true })
  }
  asset(id: string) {
    const a = this.pending.get(id) ?? this.attachments.get(id)
    if (!a) throw new Error('Attachment not found.')
    const file = path.join(this.files, storedName(a))
    if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error('Missing attachment “' + a.name + '”.')
    return { attachment: a, file }
  }
  exportTo(destination: string, data: Data) {
    return exportLibrary(destination, data, this.files)
  }
  importFrom(filename: string) {
    return importFiles(readCopy(filename), filename, this.files, () => {})
  }
}
