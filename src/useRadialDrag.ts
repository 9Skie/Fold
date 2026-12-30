import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointer, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { useApi } from './api'
import { press } from './drag'
import { someTasks } from './language'
import type { Task } from './model'
import { calm } from './motion'
import { draggedIds, listUnder, marker, nameTag, topOf, useDrop, type Spot } from './moving'
import { TAU, aimAt, capShape, findNode, type Node, type Wheel } from './radialLayout'
import { PACE } from './RadialWheel'

const nothing: ReadonlySet<string> = new Set()
/** Hold a task still on a thin ring: how long until it opens, and how long until the next one does if you just stay there. */
const HOLD = 500
const AGAIN = 1000

export function useRadialDrag(
  host: RefObject<HTMLDivElement | null>, wheel: Wheel, radius: number,
  setLevel: (level: number) => void, later: RefObject<number>,
) {
  const api = useApi()
  const drop = useDrop()
  const { root, top } = wheel
  const line = useRef<SVGRectElement>(null)
  const cap = useRef<SVGPathElement>(null)
  /** The slice that was pressed, if it was one. */
  const pressed = useRef<Element>(null)
  /** The task you hold, with everything in it. */
  const [carried, setCarried] = useState(nothing)
  /** For a drag. The wheel can change while it goes on. */
  const latest = useRef({ wheel, radius })
  useLayoutEffect(() => { latest.current = { wheel, radius } })

  /** What a held task would do here. Without `side` it goes inside. On a thin ring, `way` is where the wheel can go. */
  const aim = (p: { x: number; y: number }, task: Task, moving: ReadonlySet<string>): { spot: Spot | null; node?: Node; side?: number; way?: number } | null => {
    const other = listUnder(p)
    if (other) return { spot: other }
    const { wheel, radius } = latest.current
    const { left, top, width, height } = host.current!.getBoundingClientRect()
    const hit = aimAt(wheel, p.x - left - width / 2, p.y - top - height / 2, radius)
    const node = hit && findNode(root, hit.id)
    if (!node) return null
    // What you hold doesn't open for itself.
    const way = hit.part && moving.has(hit.part) ? undefined : hit.way
    if (moving.has(node.id) || node.kind === 'list') return { spot: null, way }
    if (node.kind === 'column') {
      return { spot: { kind: 'into', sectionId: node.id, parentId: null, beforeId: topOf(api.data, node.id, task.id), el: sliceOf(node) }, way }
    }
    const sectionId = api.taskById.get(node.id)!.sectionId
    if (!hit.side) return { spot: { kind: 'into', sectionId, parentId: node.id, el: sliceOf(node) }, way }
    const parent = node.parent!
    const next = parent.children[node.sibling + 1]
    const beforeId = (hit.side < 0 ? node : next?.id === task.id ? parent.children[node.sibling + 2] : next)?.id
    return { spot: { kind: 'between', sectionId, parentId: parent.kind === 'task' ? parent.id : null, beforeId }, node, side: hit.side }
  }
  const sliceOf = (node: Node) => host.current!.querySelector(`[data-slice="${node.id}"]`)!

  /**
   * Only tasks can be dragged: onto something to go inside it, or to the side of another task to go beside it. A column stays where it is.
   * Hold one still on a thin ring and that level opens, so it can go anywhere.
   */
  const grab = (e: ReactPointer) => {
    pressed.current = (e.target as Element).closest('[data-slice]')
    const held = findNode(root, (e.target as Element).closest<HTMLElement>('.slice')?.dataset.slice ?? null)
    if (held?.kind !== 'task') return
    clearTimeout(later.current)
    const task = api.taskById.get(held.id)!
    let moving: ReadonlySet<string>
    const view = host.current!
    let tag: ReturnType<typeof nameTag>
    let mark: ReturnType<typeof marker>
    let spot: Spot | null = null
    let turn = 0
    /** Where the wheel can go from here, and how long you have to hold still for it. */
    let way = 0
    let wait = HOLD
    /** Where the pointer came to rest, and when. */
    let rest = { x: 0, y: 0, time: 0 }
    /** When the wheel stops. Until then, letting go does what it did before. */
    let busy = 0

    const follow = (p: { x: number; y: number }) => {
      const to = aim(p, task, moving)
      if (way !== (to?.way ?? 0)) {
        way = to?.way ?? 0
        wait = HOLD
        rest.time = performance.now()
        view.dataset.opens = way > 0 ? 'down' : way ? 'up' : ''
      }
      spot = to?.spot ?? null
      mark.show(spot)
      const { wheel, radius } = latest.current
      const { style, classList } = line.current!
      const { node, side } = to ?? {}
      if (node && side) {
        const { a0, a1, r0, r1 } = wheel.arcs.get(node.id)!
        // It glides from gap to gap, the short way around. After being away it appears where it's needed.
        style.transition = classList.contains('on') ? '' : 'opacity 90ms'
        turn += ((((side < 0 ? a0 : a1) - turn) % TAU) + TAU + Math.PI) % TAU - Math.PI
        style.rotate = turn + 'rad'
        style.y = 3 - r1 * radius + 'px'
        style.height = (r1 - r0) * radius - 6 + 'px'
        // Between two groups it keeps to the one it means.
        const peers = node.parent!.children
        style.x = (side < 0 ? (node === peers[0] ? 1.5 : -1.5) : node === peers.at(-1) ? -4.5 : -1.5) + 'px'
      }
      classList.toggle('on', !!side)
      // The same bar at the outer end of a slice that takes it in. The middle has its own.
      const arc = spot?.kind === 'into' && wheel.arcs.get(spot.parentId ?? spot.sectionId)
      if (arc) cap.current!.setAttribute('d', capShape(arc, radius))
      cap.current!.classList.toggle('on', !!arc)
    }
    const hide = () => {
      line.current?.classList.remove('on')
      cap.current?.classList.remove('on')
    }
    press(e, {
      begin: () => {
        moving = draggedIds(api, task)
        tag = nameTag(api.selection.includes(task.id) ? someTasks(api.selection.ids.size) : held.title)
        mark = marker()
        setCarried(moving)
      },
      move: (p) => {
        tag.place(p)
        // A hand is never quite still.
        if (Math.hypot(p.x - rest.x, p.y - rest.y) >= 5) rest = { x: p.x, y: p.y, time: performance.now() }
        if (!busy) follow(p)
      },
      tick: (p) => {
        const time = performance.now()
        if (busy) {
          if (time < busy) return
          busy = 0
          follow(p)
          rest.time = time
          wait = AGAIN
        }
        if (!way || time - rest.time < wait) return
        hide()
        busy = time + (calm() ? 0 : PACE)
        flushSync(() => setLevel(latest.current.wheel.top + way))
      },
      end: (_, commit) => {
        mark.remove()
        hide()
        view.dataset.opens = ''
        setCarried(nothing)
        // Nowhere to go: everything is as it was before.
        if (!commit || !spot || spot.kind === 'list') setLevel(top)
        drop(task, commit ? spot : null, (change) => {
          change?.()
          tag.fade()
        })
      },
    })
  }

  return { pressed, line, cap, grab, carried }
}
