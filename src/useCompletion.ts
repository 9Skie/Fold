import { useEffect, useRef, useState } from 'react'
import type { Api } from './api'
import { tr } from './language'
import { branch, toggleCompletion } from './operations'
import type { Store } from './store'

interface Pending {
  timer: ReturnType<typeof setTimeout>
  done: boolean
}

/** Leave a short interval for the tick animation and a possible second click.
 * Save the requested state. A parent may finish this task during that interval.
 */
export function useCompletion(
  store: Store,
  edit: Api['edit'],
  say: Api['say'],
  setPicked: React.Dispatch<React.SetStateAction<string | null>>,
) {
  const pending = useRef(new Map<string, Pending>())
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    const jobs = pending.current
    return () => {
      for (const job of jobs.values()) clearTimeout(job.timer)
      jobs.clear()
    }
  }, [])

  const cancel = (id: string) => {
    const job = pending.current.get(id)
    if (!job) return false
    clearTimeout(job.timer)
    pending.current.delete(id)
    setLeaving(new Set(pending.current.keys()))
    return true
  }
  const finish = (id: string) => {
    const job = pending.current.get(id)
    if (!job) return
    cancel(id)
    const task = store.task(id)
    if (!task || task.deletedAt || !!task.doneAt === job.done) return
    if (!edit((d) => toggleCompletion(d, id))) return
    const family = branch(store.snapshot().data.tasks, id)
    setPicked((now) => (now && family.has(now) ? null : now))
    say(tr(job.done ? 'Completed' : 'Moved back to your list'), true)
  }
  const toggle = (id: string) => {
    if (cancel(id)) return
    const task = store.task(id)
    if (!task || task.deletedAt) return
    pending.current.set(id, { timer: setTimeout(finish, 180, id), done: !task.doneAt })
    setLeaving(new Set(pending.current.keys()))
  }
  const cancelLast = () => {
    const id = [...pending.current.keys()].at(-1)
    return !!id && cancel(id)
  }
  const finishAll = () => {
    for (const id of pending.current.keys()) finish(id)
  }
  return { toggle, leaving, cancelLast, finishAll }
}
