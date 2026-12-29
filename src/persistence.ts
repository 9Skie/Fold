import { changesSince, type Changes } from './changes'
import type { Data } from './model'
import type { Result } from './bridge'

export const unwrap = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.error)
  return r.value
}
const key = 'fold-preview'
export const load = () => window.fold ? unwrap(window.fold.load()) : JSON.parse(localStorage.getItem(key) || 'null')

export type Sink = (data: Data, purge: boolean) => void | string | null
type Write = (changes: Changes) => Promise<void>
export const save: Sink = (data, purge) => {
  if (window.fold) return unwrap(window.fold.save(data, purge))
  localStorage.setItem(key, JSON.stringify(data))
}

/** At most one background write in flight. Always diff from the last acknowledged
 * state. An edit made while saving must never be acknowledged by the older write.
 */
export class SaveQueue {
  private saved: Data
  private latest: Data
  private timer?: ReturnType<typeof setTimeout>
  private deadline?: ReturnType<typeof setTimeout>
  private writing = false
  private generation = 0
  private retryFull = false

  constructor(
    initial: Data,
    private report: (error: string) => void,
    private sink: Sink = save,
    private write: Write | undefined =
      sink === save && typeof window !== 'undefined' ? window.fold?.saveChanges : undefined,
  ) {
    this.saved = this.latest = initial
  }

  queue(next: Data) {
    this.latest = next
    clearTimeout(this.timer)
    this.timer = setTimeout(this.send, 140)
    // A continuous stream of keystrokes or slider events may never pause.
    this.deadline ??= setTimeout(this.send, 1000)
  }

  private cancelTimers() {
    clearTimeout(this.timer)
    clearTimeout(this.deadline)
    this.timer = this.deadline = undefined
  }

  send = async () => {
    this.cancelTimers()
    if (this.writing) return
    if (!this.write || this.retryFull) return void this.flush()
    const now = this.latest
    const generation = this.generation
    if (now === this.saved) return this.report('')
    this.writing = true
    try {
      await this.write(changesSince(this.saved, now))
      if (generation !== this.generation) return
      this.saved = now
      this.report('')
    } catch (e) {
      if (generation === this.generation) this.report((e as Error).message)
    } finally {
      if (generation === this.generation) {
        this.writing = false
        if (!this.timer && this.latest !== now) void this.send()
      }
    }
  }

  /** A synchronous request goes behind any older edits in the storage worker.
   * Only quit, explicit retry and whole-library replacement need this barrier.
   */
  flush = (checkpoint = false) => {
    this.cancelTimers()
    this.generation++
    try {
      if (this.retryFull || this.writing || this.saved !== this.latest) this.sink(this.latest, false)
      else if (checkpoint && this.sink === save && window.fold) unwrap(window.fold.checkpoint())
      this.reset(this.latest)
      this.report('')
      return true
    } catch (e) {
      this.retryFull = true
      this.writing = false
      this.report((e as Error).message)
      return false
    }
  }

  reset(data: Data) {
    this.cancelTimers()
    this.generation++
    this.writing = this.retryFull = false
    this.saved = this.latest = data
  }
}
