// Things slide to where they belong instead of teleporting. capture() records
// where every tracked element is right before a change, play() runs after React
// has committed: what moved slides, what is new fades in, what is gone fades
// out where it was, and cards grow or shrink to their new height.

export const EASE = 'cubic-bezier(.22,.8,.24,1)'
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export interface Pace { duration: number; easing: string }
const MOVE: Pace = { duration: 240, easing: EASE }

type Spot = { left: number; top: number }
type Was = Spot & { width?: number; height?: number; el?: HTMLElement; home?: HTMLElement | null }
let before: Map<string, Was> | null = null
let taken = 0

const tracked = () => [...document.querySelectorAll<HTMLElement>('[data-flip]')]
const fresh = () => before && performance.now() - taken < 120
const visible = ({ left, top, width = 0, height = 0 }: Was) =>
  top < innerHeight && top + height > 0 && left < innerWidth && left + width > 0

export function capture() {
  if (fresh()) return
  before = new Map(tracked().map((el) => {
    const { left, top, width, height } = el.getBoundingClientRect()
    return [el.dataset.flip!, { left, top, width, height, el, home: el.parentElement }]
  }))
  taken = performance.now()
}

/** A dropped item continues from under the pointer, not from where it was picked up. */
export function captureFrom(id: string, box: Spot) {
  before = null
  capture()
  before!.set(id, { ...before!.get(id), left: box.left, top: box.top })
}

/** The old look of a card that changes in its own way. play() then only moves what is around it. */
export function claim(id: string, card: HTMLElement) {
  const was = fresh() && !calm() ? before!.get(id) : undefined
  if (!was?.el || was.el.isConnected) return
  for (const el of [card, ...card.querySelectorAll<HTMLElement>('[data-flip]')]) before!.set(el.dataset.flip!, el.getBoundingClientRect())
  return was as Required<Was>
}

export function play(pace = MOVE) {
  const old = fresh() ? before : null
  before = null
  if (!old || calm()) return
  const nodes = tracked()
  for (const el of nodes) for (const a of el.getAnimations()) if (a.id === 'flip') a.cancel()
  const now = nodes.map((el) => el.getBoundingClientRect())
  const slide = (el: Element, frames: Keyframe[], duration = pace.duration) => {
    const a = el.animate(frames, { ...pace, duration })
    a.id = 'flip'
    return a
  }

  const shift = new Map<Element, { x: number; y: number }>()
  nodes.forEach((el, i) => {
    const from = old.get(el.dataset.flip!)
    // Nested items already move with their container. Animate only the rest.
    const host = el.parentElement?.closest('[data-flip]')
    const carried = (host && shift.get(host)) || { x: 0, y: 0 }
    if (!from) {
      shift.set(el, carried)
      if (host && !old.has((host as HTMLElement).dataset.flip!)) return
      slide(el, [{ opacity: 0, translate: '0 -4px' }, { opacity: 1, translate: '0 0' }], 200)
      return
    }
    const x = from.left - now[i].left
    const y = from.top - now[i].top
    shift.set(el, { x, y })
    if (el.dataset.card !== undefined && from.height && Math.abs(from.width! - now[i].width) < 1) {
      const more = now[i].height - from.height
      if (more > 1) slide(el, [{ clipPath: `inset(0 0 ${more}px round 10px)` }, { clipPath: 'inset(0 0 0 round 10px)' }])
      if (more < -1) shrink(el, from.height, now[i].height, pace)
    }
    const dx = x - carried.x
    const dy = y - carried.y
    if ((Math.abs(dx) < 1 && Math.abs(dy) < 1) || (!visible(from) && !visible(now[i]))) return
    slide(el, [{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }])
  })

  const here = new Set(nodes.map((el) => el.dataset.flip!))
  const gone: Gone[] = []
  for (const [id, { el, home, ...at }] of old) {
    // Anything inside something else that left goes along with it.
    if (here.has(id) || !el || el.isConnected || el.parentElement || !home?.isConnected || !visible(at)) continue
    // Subtasks go under the edge of the card that is closing over them.
    gone.push({ el, home: home.closest('[data-card]')?.querySelector<HTMLElement>(':scope > .card-back') ?? home, ...at })
  }
  fadeOut(gone)
}

/** The card is already its new size. A copy of its background closes up behind it. */
function shrink(card: HTMLElement, from: number, to: number, pace: Pace) {
  card.querySelector(':scope > .card-back')?.remove()
  const back = document.createElement('div')
  back.className = 'card-back'
  back.style.height = from + 'px'
  card.prepend(back)
  after(
    back.animate(
      [{ clipPath: 'inset(0 0 0 round 10px)' }, { clipPath: `inset(0 0 ${from - to}px round 10px)` }],
      pace,
    ),
    () => back.remove(),
  )
}

export function after(a: Animation, done: () => void) {
  a.onfinish = a.oncancel = done
}

/** Nothing should find, focus, click or read what is only fading. A folded task keeps its arrow the way it was. */
export function picture(el: HTMLElement) {
  for (const n of [el, ...el.querySelectorAll('*')]) {
    for (const name of n.getAttributeNames()) if (/^(data-|aria-(?!expanded)|role$|id$|title$|tabindex$)/.test(name)) n.removeAttribute(name)
  }
  el.inert = true
  el.ariaHidden = 'true'
  return el
}

type Gone = Spot & { el: HTMLElement; home: HTMLElement; width?: number; height?: number; fixed?: boolean }

/** React has already let go of these. They stay on screen a moment longer, out of the way, and fade. */
function fadeOut(gone: Gone[], to: Keyframe = { opacity: 0, scale: 0.98 }, duration = 150) {
  for (const { el, home, width, height, fixed } of gone) {
    picture(el).classList.add('going')
    // Out of the flow, so what remains closes up at once.
    Object.assign(el.style, {
      position: fixed ? 'fixed' : 'absolute', left: '0', top: '0', width: width + 'px', height: height + 'px',
    })
    if (fixed) home.append(el)
    else home.prepend(el)
  }
  const at = gone.map(({ el }) => el.getBoundingClientRect())
  gone.forEach(({ el, left, top }, i) => {
    for (const a of el.getAnimations()) a.cancel()
    Object.assign(el.style, { left: left - at[i].left + 'px', top: top - at[i].top + 'px' })
    after(el.animate([{}, to], { duration, easing: 'ease-out', fill: 'forwards' }), () => el.remove())
  })
}

/**
 * Popovers, dialogs and messages fade away instead of blinking off.
 * Call it while the element is being removed (from a layout effect's cleanup).
 */
export function fadeAway(el: HTMLElement, to?: Keyframe) {
  if (calm() || !el.isConnected) return
  const { left, top, width, height } = el.getBoundingClientRect()
  if (width) queueMicrotask(() => {
    if (!el.isConnected) fadeOut([{ el, home: document.body, left, top, width, height, fixed: true }], to, 120)
  })
}

/** Focus the live row once, after its list and any folded parents have mounted. */
export function revealRow(id: string) {
  const row = document.querySelector<HTMLElement>(`.view:not([inert]) [data-row="${id}"]`)
  if (!row) return
  const center = () => row.scrollIntoView({ block: 'center', inline: 'center' })
  center()
  row.focus({ preventScroll: true })
  row.dataset.revealed = ''
  // During a jump the outgoing panel can leave less than one column of
  // space. Keep the task centered until the panel finishes sliding away.
  const panel = row.closest('.stage')?.querySelector<HTMLElement>('.panel-track[data-size="closed"]')
  let closing: ResizeObserver | undefined
  if (panel?.offsetWidth) {
    closing = new ResizeObserver((_, observer) => {
      if (panel.dataset.size !== 'closed') return observer.disconnect()
      center()
      if (!panel.offsetWidth) observer.disconnect()
    })
    closing.observe(panel)
  }
  const clear = () => {
    closing?.disconnect()
    delete row.dataset.revealed
    row.removeEventListener('blur', clear)
  }
  row.addEventListener('blur', clear)
  return clear
}

/**
 * The task panel slides in over part of a view's width. It pushes the open item
 * along instead of covering it. `inset` is the part of the left edge that is taken.
 */
export function keepInView(view: HTMLElement, item: () => Element | null | undefined, inset = 0) {
  let width = view.offsetWidth
  const watch = new ResizeObserver(() => {
    const box = view.getBoundingClientRect()
    const shrunk = width - box.width
    width = box.width
    const at = item()?.getBoundingClientRect()
    if (!at || shrunk <= 0 || at.left > box.right + shrunk) return
    // Something small that was half hidden catches up on the way.
    const pace = at.width + 28 < box.width - inset ? 2 : 1
    const over = Math.min(at.right + 14 - box.right, shrunk * pace + 1, at.left - 14 - box.left - inset)
    if (over > 0) view.scrollLeft += over
  })
  watch.observe(view)
  return () => watch.disconnect()
}

/** React drops the old screen at once. The stage keeps it in place until the new one has faded in over it. */
export const linger = (stage: HTMLElement | null) => {
  if (stage) stage.removeChild = (child) => {
    const old = child as unknown as HTMLElement
    // It is only a picture now: under everything on the new screen, and nothing should find it.
    // Never let a retained screen cover the new one, irrespective of DOM order.
    old.style.zIndex = '-1'
    if (old.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()
    old.ariaHidden = 'true'
    old.inert = true
    for (const n of old.querySelectorAll('[id],[data-flip],[data-row],[data-section]')) {
      // The wheel is painted with gradients, and finds them by their id.
      if (n instanceof SVGGradientElement) continue
      for (const name of ['id', 'data-flip', 'data-row', 'data-section']) n.removeAttribute(name)
    }
    if (calm()) old.remove()
    else old.animate(null, 220).onfinish = () => old.remove()
    return child
  }
}
/** A new screen fades in as one piece, so nothing on it has to do so by itself. */
export const arrive = (view: HTMLElement | null) => {
  for (const a of view?.getAnimations({ subtree: true }) ?? []) if ((a.effect as KeyframeEffect).target !== view) a.finish()
}
