import { flushSync } from 'react-dom'
import type { PointerEvent } from 'react'
import type { Data, Task } from './model'
import { selectedBranches } from './batch'
import { branch, moveTask } from './operations'
import { useApi, type Api } from './api'
import { lift } from './drag'
import { EASE, calm } from './motion'

/* Moving tasks around, the same in every view: let go between two tasks to reorder, or on one to make it a subtask. */

/* What you hold. Each list cuts off whatever leaves it, so a copy flies above them and trades places
   with the real one when it is there. */

const flights = new Set<() => void>()
/** The next change starts from where things are on screen. */
export const settle = () => flights.forEach((end) => end())

/** How far in the checkbox or the name sits. Nesting changes that. */
const inset = (el: Element) => {
  const a = el.getBoundingClientRect()
  const b = (el.querySelector('.check, h2') ?? el).getBoundingClientRect()
  return { x: b.left - a.left, y: b.top - a.top }
}

export function fly(ghost: HTMLElement, real: HTMLElement, from = inset(ghost)) {
  for (const a of real.getAnimations({ subtree: true })) if (a.id === 'flip') a.cancel()
  const to = inset(real)
  let { left, top } = real.getBoundingClientRect()
  // What it is inside may still be sliding. Aim for where that will stop.
  for (let p = real.parentElement; p; p = p.parentElement) {
    const { e, f } = new DOMMatrix(getComputedStyle(p).transform)
    left -= e
    top -= f
  }
  const show = () => real.classList.remove('lifted', 'landing')
  const end = () => {
    flights.delete(end)
    show()
    ghost.remove()
  }
  flights.add(end)
  ghost.classList.add('down')
  ghost.dataset.flip = real.dataset.flip
  ghost.style.setProperty('--shift', to.x - from.x + 'px')
  // If its place is scrolled out of sight there is nowhere to land, and it fades instead.
  const list = real.parentElement!.closest('.column > .cards, .page, .g-scroll, .g-loose')?.getBoundingClientRect()
  const hidden = list && (top + real.offsetHeight < list.top || top > list.bottom)
  // A subtask is narrower than a card.
  const there = hidden ? { opacity: 0 } : { translate: `${left}px ${top + to.y - from.y}px`, width: real.offsetWidth + 'px' }
  ghost.animate([{}, there], { duration: 220, easing: EASE, fill: 'forwards' }).onfinish = () => {
    if (!flights.has(end)) return
    show()
    ghost.animate([{}, { opacity: 0 }], { duration: 90, fill: 'forwards' }).onfinish = end
  }
}

/**
 * A dragged card, column or name follows the pointer, then lands wherever the change put it, or back home.
 * `find` is for when it can end up looking like something else.
 */
export function pickUp(e: PointerEvent<HTMLElement>, el: HTMLElement, find = `#root [data-flip="${el.dataset.flip}"]`) {
  settle()
  const from = inset(el)
  const { place } = lift(el, e.clientX, e.clientY)
  const ghost = document.body.lastElementChild as HTMLElement
  ghost.inert = true
  ghost.style.maxHeight = el.offsetHeight + 'px'
  const list = el.querySelector('.cards')
  if (list) ghost.querySelector('.cards')!.scrollTop = list.scrollTop
  el.classList.add('lifted')
  const land = (change?: () => void) => {
    if (change) flushSync(change)
    const real = document.querySelector<HTMLElement>(find)
    if (real && !calm()) {
      if (change) real.classList.add('landing')
      return fly(ghost, real, from)
    }
    real?.classList.remove('lifted')
    ghost.animate([{}, { opacity: 0, scale: 0.98 }], { duration: calm() ? 0 : 150, fill: 'forwards' }).onfinish = () => ghost.remove()
  }
  return { ghost, place, land }
}

/** Only its name, beside the pointer, for what has no card of its own to lift. */
export function nameTag(title: string) {
  const el = document.body.appendChild(document.createElement('div'))
  el.className = 'ghost tag'
  el.textContent = title
  return {
    el,
    place: (p: { x: number; y: number }) => { el.style.translate = `${p.x + 12}px ${p.y + 12}px` },
    fade: () => { el.animate([{}, { opacity: 0 }], { duration: calm() ? 0 : 140, fill: 'forwards' }).onfinish = () => el.remove() },
  }
}

/** Inbox rows can be wider than the destination board. Carry just the name. */
export function pickUpName(row: HTMLElement, title: string) {
  settle()
  const tag = nameTag(title)
  row.classList.add('lifted')
  return {
    ghost: tag.el,
    place: tag.place,
    land(change?: () => void) {
      row.classList.remove('lifted')
      change?.()
      tag.fade()
    },
  }
}

/** Sent to a list from a menu, its name flies into that list in the sidebar, so you see where it went. */
export function sendOff(row: Element, title: string, listId: string, send: () => boolean) {
  const from = row.querySelector('.title')!.getBoundingClientRect()
  if (!send() || calm()) return
  // A closed sidebar is still there, just past the edge. It flies out of sight.
  const list = document.querySelector(`.side-lists [data-list="${listId}"]`)!
  list.scrollIntoView({ block: 'nearest' })
  const to = list.querySelector('.name')!.getBoundingClientRect()
  const { el } = nameTag(title)
  // Its text starts right on top of the row's, and ends on the name of the list.
  const [w, h] = [11, el.offsetHeight / 2]
  const go = (frames: Keyframe[], easing: string, composite?: CompositeOperation) =>
    el.animate(frames, { duration: FLIGHT, easing, composite, fill: 'forwards' })
  // Down and across at a different pace, which bends the way there a little.
  go([{ translate: `${from.left - w}px 0` }, { translate: `${to.left - w}px 0` }], 'cubic-bezier(.45,.05,.25,1)')
  go([{ translate: `0 ${from.top + 10 - h}px` }, { translate: `0 ${to.top + to.height / 2 - h}px` }], EASE, 'add')
  go([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, scale: 0.9, offset: 0.7 }, { opacity: 0, scale: 0.7 }], 'linear').onfinish = () => el.remove()
  list.animate(
    [{ backgroundColor: 'var(--active)', boxShadow: 'inset 0 0 0 1.5px var(--focus)' }, { boxShadow: 'inset 0 0 0 1.5px transparent' }],
    { delay: FLIGHT * 0.75, duration: 600, easing: 'ease-out' },
  )
}
const FLIGHT = 520

/* Where it would go */

/** Its column, the task around it if there is one, and what comes after it. Without that it is the last one. */
interface Target {
  sectionId: string
  parentId: string | null
  beforeId?: string
}
export type Spot =
  /** `line` is where that is on screen. */
  | (Target & { kind: 'between'; line?: { x: number; y: number; width: number } })
  | (Target & { kind: 'into'; el: Element })
  | { kind: 'list'; listId: string; el: Element }

/** Lists in the sidebar take tasks too. */
export function listUnder(p: { x: number; y: number }): Extract<Spot, { kind: 'list' }> | null {
  const el = document.elementFromPoint(p.x, p.y)?.closest<HTMLElement>('[data-list]')
  return el ? { kind: 'list', listId: el.dataset.list!, el } : null
}

export interface RowBox {
  id: string
  /** A card can show a descendant in place of its root. Drop into the visible task. */
  intoId?: string
  el: Element
  depth: number
  top: number
  bottom: number
}

/** The place in one column that is meant by a point on screen: between two of its rows, or on one. */
export function spotAmong(rows: RowBox[], p: { x: number; y: number }, tasks: ReadonlyMap<string, Task>, { sectionId, from, to, top, bottom, gap = 0 }: {
  sectionId: string
  /** Where a line starts and ends at each level. */
  from: (depth: number) => number
  to: (depth: number) => number
  /** The start of the list, for when nothing is in it. */
  top: number
  /** The last card can extend below its last row, e.g. for a scrollbar. */
  bottom?: number
  /** The space between two rows. Without any, the end of a group is also the end of its card. */
  gap?: number
}): Spot {
  const line = (depth: number, y: number, parentId: string | null, beforeId?: string): Spot => (
    { kind: 'between', sectionId, parentId, beforeId, line: { x: from(depth), y, width: to(depth) - from(depth) } }
  )
  const siblingAfter = (id: string) => {
    const t = tasks.get(id)!
    const peers = rows.filter((r) => tasks.get(r.id)!.parentId === t.parentId)
    return peers[peers.findIndex((r) => r.id === id) + 1]?.id
  }
  if (!rows.length) return line(0, top, null)
  const over = rows.findIndex((r) => p.y < r.bottom)
  const i = over < 0 ? rows.length : over
  const row = rows[i]
  // Below everything, or in the gap between two cards.
  if (!row || (p.y < row.top && row.depth === 0)) {
    return line(0, row ? row.top - gap / 2 : (bottom ?? rows[i - 1].bottom) + gap / 2, null, row?.id)
  }
  const edge = Math.min(12, (row.bottom - row.top) * 0.3)
  const t = tasks.get(row.id)!
  if (p.y < row.top + edge) return line(row.depth, row.top - gap / 2, t.parentId, row.id)
  const into = row.intoId ?? row.id
  if (p.y <= row.bottom - edge) return { kind: 'into', sectionId, parentId: into, el: row.el }
  const next = rows[i + 1]
  if (next && next.depth > row.depth) return line(next.depth, next.top - gap / 2, into, next.id)
  // At the end of a nested group, moving left steps out of it one level at a time.
  let task = t
  let depth = row.depth
  const floor = next?.depth || (gap ? Math.min(1, depth) : 0)
  while (depth > floor && p.x < from(depth)) {
    task = tasks.get(task.parentId!)!
    depth--
  }
  return line(depth, row.bottom + gap / 2, task.parentId, siblingAfter(task.id))
}

/** Shows it: a line between two tasks, or a light on what takes it in. */
export function marker() {
  const line = document.body.appendChild(document.createElement('div'))
  line.className = 'drop-line'
  let lit: Element | null = null
  const show = (spot: Spot | null) => {
    const el = spot && spot.kind !== 'between' ? spot.el : null
    if (lit !== el) {
      lit?.classList.remove('into', 'target')
      el?.classList.add(spot!.kind === 'list' ? 'target' : 'into')
      lit = el
    }
    const at = spot?.kind === 'between' && spot.line
    if (at) {
      // It glides from gap to gap. After being away it appears where it is needed.
      line.style.transition = line.style.opacity === '1' ? '' : 'opacity 90ms'
      Object.assign(line.style, { left: at.x + 'px', top: at.y - 1 + 'px', width: at.width + 'px' })
    }
    line.style.opacity = at ? '1' : '0'
  }
  return {
    show,
    remove() {
      show(null)
      line.remove()
    },
  }
}

/* The move itself */

const isOpen = (t: Task) => !t.doneAt && !t.deletedAt
/** What comes to a column without a place of its own goes on top, like a new task. */
export const topOf = (data: Pick<Data, 'tasks'>, sectionId: string, except: string) =>
  data.tasks.find((t) => t.sectionId === sectionId && !t.parentId && isOpen(t) && t.id !== except)?.id

/** A group drag cannot target any of the selected tasks or their descendants. */
export function draggedIds(api: Api, task: Task) {
  if (api.selection.ids.size && !api.selection.ids.has(task.id)) api.selection.clear()
  return api.selection.includes(task.id)
    ? selectedBranches(api.data.tasks, api.selection.ids).ids
    : branch(api.data.tasks, task.id)
}

/** Moves the task to where it was let go, or lets it go back home. `land` runs the change, if there is one, and brings what you hold there. */
export function useDrop() {
  const api = useApi()
  return (task: Task, spot: Spot | null, land: (change?: () => void) => void, { shown = () => true, also }: {
    /** A view that leaves some of them out. The place is meant among the others. */
    shown?: (id: string) => boolean
    /** Part of the same change. */
    also?: (data: Data) => void
  } = {}) => {
    if (!spot) return land()
    const group = api.selection.includes(task.id)
    if (spot.kind === 'list') {
      if (api.place(task.sectionId).list.id === spot.listId) return land()
      return land(() => api.selection.send(task.id, spot.listId))
    }
    const { sectionId, parentId } = spot
    const peers = api.data.tasks.filter((t) => t.sectionId === sectionId && t.parentId === parentId && isOpen(t))
    const seen = peers.filter((t) => shown(t.id))
    let before = spot.beforeId
    // Put back where it was: nothing changes, so there is nothing to undo.
    if (!group && seen.includes(task) && seen[seen.indexOf(task) + 1]?.id === before) return land()
    if (!before) {
      // Right after the last one you see, even if another view has more.
      const others = peers.filter((t) => t !== task && (!group || !api.selection.ids.has(t.id)))
      const last = others.findLast((t) => shown(t.id))
      before = last && others[others.indexOf(last) + 1]?.id
    }
    land(() => {
      if (spot.kind === 'into' && parentId) api.collapse(parentId, false)
      if (group) return api.selection.move(sectionId, { parentId, beforeId: before }, also)
      api.edit((d) => {
        moveTask(d, task.id, sectionId, parentId, before)
        also?.(d)
      })
    })
  }
}

/** Tab makes it a subtask of the one above, ⇧Tab takes it one step back out. Says whether there was anywhere to go. */
export function nest(api: Api, task: Task, out: boolean, { shown = () => true, also }: { shown?: (id: string) => boolean; also?: (data: Data) => void } = {}) {
  const inside = (parentId: string | null, all = false) =>
    api.data.tasks.filter((t) => t.sectionId === task.sectionId && t.parentId === parentId && isOpen(t) && (all || shown(t.id)))
  const parent = task.parentId ? api.taskById.get(task.parentId) : undefined
  const peers = inside(task.parentId)
  const above = peers[peers.indexOf(task) - 1]
  if (out ? !parent : !above) return false
  flushSync(() => {
    if (!out) api.collapse(above.id, false)
    // Right after the one it was in, even if another view has more in between.
    const uncles = out ? inside(parent!.parentId, true) : []
    api.edit((d) => {
      if (out) moveTask(d, task.id, task.sectionId, parent!.parentId, uncles[uncles.indexOf(parent!) + 1]?.id)
      else moveTask(d, task.id, task.sectionId, above.id)
      also?.(d)
    })
  })
  return true
}

/** Whether anything in it has a date. */
export const isDated = (data: Data, ids: ReadonlySet<string>) =>
  data.tasks.some((t) => ids.has(t.id) && t.date && isOpen(t))
