import type { PointerEvent as ReactPointer } from 'react'

export type Point = { x: number; y: number; dx: number; dy: number }

interface Handlers {
  /** Return false to refuse the drag. */
  begin?: (p: Point) => boolean | void
  move: (p: Point) => void
  /** commit is false when Escape or a lost window cancels the gesture. */
  end: (p: Point, commit: boolean) => void
  /** Runs every frame while dragging, for edge scrolling. */
  tick?: (p: Point) => void
  threshold?: number
  mode?: 'is-dragging' | 'is-resizing-x' | 'is-resizing-y'
}

let cancelActive: (() => void) | undefined

/** A shortcut can replace a view while the pointer is still down. Release
 * its global handlers and previews before React removes the view's DOM.
 */
export function cancelGesture() {
  cancelActive?.()
}

/** One gesture for the whole app: press, pass a small threshold, drag, release. */
export function press(e: ReactPointer | PointerEvent, h: Handlers) {
  if (e.button !== 0) return
  cancelGesture()
  const { pointerId, clientX, clientY } = e
  const mode = h.mode ?? 'is-dragging'
  let point: Point = { x: clientX, y: clientY, dx: 0, dy: 0 }
  let live = false
  let frame = 0
  const at = (ev: PointerEvent): Point => ({
    x: ev.clientX,
    y: ev.clientY,
    dx: ev.clientX - clientX,
    dy: ev.clientY - clientY,
  })
  const loop = () => {
    h.tick?.(point)
    if (live) frame = requestAnimationFrame(loop)
  }
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return
    point = at(ev)
    if (!live) {
      if (Math.hypot(point.dx, point.dy) < (h.threshold ?? 5)) return
      if (h.begin?.(point) === false) return stop()
      live = true
      getSelection()?.removeAllRanges()
      document.documentElement.classList.add(mode)
      if (h.tick) frame = requestAnimationFrame(loop)
    }
    h.move(point)
  }
  const finish = (commit: boolean) => {
    const was = live
    stop()
    if (!was) return
    // Releasing a drag also fires a click on whatever is underneath. Swallow it.
    const swallow = (ev: Event) => {
      ev.stopPropagation()
      ev.preventDefault()
    }
    const over = () => setTimeout(() => window.removeEventListener('click', swallow, true))
    window.addEventListener('click', swallow, { capture: true, once: true })
    // After Escape you still hold it, so that click is yet to come.
    if (commit) over()
    else for (const name of ['pointerup', 'pointerdown']) window.addEventListener(name, over, { capture: true, once: true })
    h.end(point, commit)
  }
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return
    point = at(ev)
    finish(true)
  }
  const cancel = () => finish(false)
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape' || !live) return
    ev.preventDefault()
    ev.stopPropagation()
    cancel()
  }
  function stop() {
    if (cancelActive === cancel) cancelActive = undefined
    live = false
    cancelAnimationFrame(frame)
    document.documentElement.classList.remove(mode)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('blur', cancel)
    window.removeEventListener('keydown', key, true)
  }
  cancelActive = cancel
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('blur', cancel)
  window.addEventListener('keydown', key, true)
}

/** Pulling an edge. The size follows the pointer without redrawing the app, and is kept when you let go. */
export function pullEdge(e: ReactPointer, { from, min, max, toward = 1, apply, keep }: {
  from: number
  min: number
  max: number
  /** -1 when pulling left makes it bigger. */
  toward?: 1 | -1
  apply: (size: number) => void
  keep: (size: number) => void
}) {
  let size = from
  press(e, {
    mode: 'is-resizing-x',
    threshold: 1,
    move: (p) => apply((size = Math.round(Math.max(min, Math.min(from + p.dx * toward, max))))),
    end: (_, commit) => (commit ? keep(size) : apply(from)),
  })
}

/** Speed ramps up as the pointer nears the edge. */
export function edgeSpeed(value: number, low: number, high: number, zone = 48) {
  if (value < low + zone) return -Math.min(14, ((low + zone - value) / zone) * 11)
  if (value > high - zone) return Math.min(14, ((value - high + zone) / zone) * 11)
  return 0
}

/** A lifted copy of an element that follows the pointer. */
export function lift(el: HTMLElement, x: number, y: number) {
  const box = el.getBoundingClientRect()
  const ghost = el.cloneNode(true) as HTMLElement
  ghost.classList.add('ghost')
  ghost.removeAttribute('data-flip')
  for (const n of ghost.querySelectorAll('[data-flip],[data-row],[id]')) {
    n.removeAttribute('data-flip')
    n.removeAttribute('data-row')
    n.removeAttribute('id')
  }
  ghost.style.width = box.width + 'px'
  ghost.style.left = ghost.style.top = '0'
  document.body.append(ghost)
  const place = (p: { x: number; y: number }) => {
    // Not a transform: that would be tilted along with it, and drift.
    ghost.style.translate = `${box.left + p.x - x}px ${box.top + p.y - y}px`
  }
  place({ x, y })
  return {
    place,
    box: () => ghost.getBoundingClientRect(),
    remove: () => ghost.remove(),
  }
}
