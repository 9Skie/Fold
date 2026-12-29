import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Api } from './api'
import type { TaskMap } from './model'
import { TURN, turn } from './cardTurn'
import { capture, play } from './motion'

/** Zero-based. The fifth level becomes the first level of the next view. */
export const LAST_LEVEL = 4
export const previousPage = (path: string[]) => path[Math.max(0, path.length - 1 - LAST_LEVEL)]
type Paths = ReadonlyMap<string, string[]>

function pathTo(tasks: TaskMap, id: string) {
  const path: string[] = []
  for (let t = tasks.get(id); t; t = t.parentId ? tasks.get(t.parentId) : undefined) {
    if (t.doneAt || t.deletedAt) return []
    path.push(t.id)
  }
  return path.reverse()
}

/** A path starts at the real top-level task and ends at the one filling the card.
 * Ordinary cards need no entry. Nothing here changes the stored hierarchy. */
function setPath(paths: Paths, path: string[]): Paths {
  const next = new Map(paths)
  if (path.length > 1) next.set(path[0], path)
  else next.delete(path[0])
  return next
}

/** Jump directly to the page that contains a task, keeping its parent in view. */
function pageFor(tasks: TaskMap, id: string) {
  const path = pathTo(tasks, id)
  const start = Math.max(0, Math.floor((path.length - 2) / LAST_LEVEL) * LAST_LEVEL)
  return path.slice(0, start + 1)
}

/** Completing, moving or deleting a branch can invalidate part of a breadcrumb. */
function livePaths(paths: Paths, tasks: TaskMap) {
  let result = paths
  for (const path of paths.values()) {
    const broken = path.findIndex((id, i) => {
      const t = tasks.get(id)
      return !t || t.doneAt || t.deletedAt || t.parentId !== (path[i - 1] ?? null)
    })
    if (broken >= 0) result = setPath(result, path.slice(0, Math.max(1, broken)))
  }
  return result
}

const cardFor = (id: string) => document.querySelector<HTMLElement>(`.view:not([inert]) [data-card="${id}"]`)

export function useCardNavigation(api: Api, board: boolean, initial?: string) {
  const { taskById: tasks, selected } = api
  const [saved, setSaved] = useState<Paths>(() => {
    const target = initial || selected
    return board && target ? setPath(new Map(), pageFor(tasks, target)) : new Map()
  })
  const paths = useMemo(() => livePaths(saved, tasks), [saved, tasks])
  if (paths !== saved) setSaved(paths)
  const shown = useRef(paths)
  const focused = useRef<string | null>(null)

  const visit = (path: string[], focus: string | null) => {
    const card = path[0] && cardFor(path[0])
    if (!card || card.dataset.flip === path.at(-1)) return
    focused.current = focus
    capture()
    setSaved(setPath(paths, path))
  }

  useLayoutEffect(() => {
    const last = shown.current
    shown.current = paths
    const focus = focused.current
    focused.current = null
    const turns: (() => void)[] = []
    for (const root of new Set([...last.keys(), ...paths.keys()])) {
      const [from, to] = [last, paths].map((p) => p.get(root) ?? [root])
      const card = cardFor(root)
      if (!card || from.at(-1) === to.at(-1)) continue
      const row = focus && card.querySelector<HTMLElement>(`[data-row="${focus}"]`)
      if (row) {
        row.focus({ preventScroll: true })
        const target = (to.length > from.length && card.querySelector('.card-path')) || row
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
      const go = turn(card, from, to)
      if (go) turns.push(go)
    }
    // What is around it makes room at the same pace.
    if (turns.length) play(TURN)
    for (const go of turns) go()
  }, [paths])

  // Search and the task panel can open a task outside the branch currently on screen.
  useLayoutEffect(() => {
    if (board && selected && !document.querySelector(`.view:not([inert]) [data-row="${selected}"]`))
      visit(pageFor(tasks, selected), null)
  }, [board, selected])

  return {
    paths,
    atLimit(id: string) {
      if (!board) return false
      const path = pathTo(tasks, id)
      return path.length - (paths.get(path[0])?.length ?? 1) === LAST_LEVEL
    },
    go(id: string, focus: string | null = id) {
      api.selection.clear()
      api.collapse(id, false)
      visit(pathTo(tasks, id), focus)
    },
    reveal(id: string) {
      if (board) visit(pageFor(tasks, id), id)
    },
  }
}
