import type { Priority } from './model'
import { hubLabel, labelFor, type Label, type Measure } from './radialLabels'
import { findNode, type Node } from './radialTree'
export { labelFor, type Label, type Measure } from './radialLabels'
export { groupProgress } from './progress'
export { findNode, pathTo, radialTree, type Node } from './radialTree'

/** Angles run clockwise from twelve o'clock. Radii are fractions of the wheel, so resizing never relayouts. */
export interface Arc {
  id: string
  title: string
  kind: Node['kind']
  a0: number
  a1: number
  r0: number
  r1: number
  /** 0, 1 and 2 are the full ones. The thin one inside of them is -1, and the thin one outside is 3. */
  ring: number
  progress: number
  priority: Priority
  /** Its progress is also written under its name. */
  share?: boolean
  unsorted?: boolean
  /** Its priority shows as a colored rim. 1 is a full one, and in between it comes or goes. */
  rim: number
}
export interface Wheel {
  root: Node
  /** How many levels are above the first full ring. The last one of them is the thin ring around the middle. */
  top: number
  hub: number
  edges: number[]
  arcs: Map<string, Arc>
  /** Where everything else in it waits: closed into the middle, or past the edge. */
  away: Map<string, Arc>
  /** Clockwise, non-overlapping slices for hit testing. A pinned selection lies above them. */
  rings: Arc[][]
  kept?: Arc
}

export const TAU = Math.PI * 2
/** The middle and three rings around it. */
export const MAX_RINGS = 3
/** Where the middle and each ring end, for one, two or three rings. Names run across a ring, and those of columns are the shortest. */
const splits = {
  list: [[0.36, 1], [0.25, 0.54, 1], [0.2, 0.42, 0.74, 1]],
  inside: [[0.36, 1], [0.27, 0.64, 1], [0.22, 0.48, 0.74, 1]],
}
/** The levels right above and right below the full rings show as a thin one: around the middle, and around everything. */
const THIN = 0.038
const EDGE = [1.004, 1.004 + THIN]
/** How far the wheel goes with the thin ring around it. */
export const OUTSIDE = EDGE[1]

export const depthOf = (node: Node) => node.height
/** How far down the wheel can go with the deepest level on a full ring. */
export const deepest = (root: Node) => Math.max(0, depthOf(root) - MAX_RINGS)

/** On a thin ring there is only the slice itself: no name, no progress and no color. */
const isThin = ({ ring, r0 }: Pick<Arc, 'ring' | 'r0'>) => ring < 0 || r0 > 1

/** Every level gets its ring, from the inside out, and each parent's width is shared among its children. */
function spread(root: Node, ringOf: (level: number) => Pick<Arc, 'ring' | 'r0' | 'r1'>, limit = Infinity) {
  const arcs = new Map<string, Arc>()
  const rings: ReturnType<typeof ringOf>[] = []
  for (let i = root.start + 1; i < root.end; i++) {
    const node = root.index.order[i]
    const level = node.depth - root.depth - 1
    const parent = node.parent!
    const outer = arcs.get(parent.id)
    const start = outer?.a0 ?? 0
    const end = outer?.a1 ?? TAU
    const a0 = node.sibling ? arcs.get(parent.children[node.sibling - 1].id)!.a1 : start
    const a1 = node.sibling + 1 === parent.children.length ? end : a0 + ((end - start) * node.weight) / parent.childWeight
    const ring = (rings[level] ??= ringOf(level))
    const { id, title, kind, progress, priority, share, unsorted } = node
    arcs.set(id, { id, title, kind, a0, a1, ...ring, progress, priority, share, unsorted, rim: priority && !isThin(ring) ? 1 : 0 })
    if (level + 1 >= limit) i = node.end - 1
  }
  return arcs
}

/** `level` is how many levels down the first full ring is. `keep` is the selected one. It can always be seen, wherever it is. */
export function layoutWheel(root: Node, level = 0, keep?: string): Wheel {
  const top = Math.max(0, Math.min(level, deepest(root)))
  const count = Math.max(1, Math.min(MAX_RINGS, depthOf(root)))
  const plain = splits[root.kind === 'list' ? 'list' : 'inside'][count - 1]
  const hub = plain[0]
  // Further down there are tasks on all of them, so they share what the thin one leaves.
  const inner = hub + THIN
  const edges = top ? [hub, inner, ...Array.from({ length: count }, (_, i) => inner + ((1 - inner) * (i + 1)) / count)] : plain
  const full = edges.slice(-count - 1)
  const around = (ring: number) => {
    if (ring < -1) return [hub, hub]
    if (ring < 0) return [hub, inner]
    if (ring < count) return [full[ring], full[ring + 1]]
    return ring > count ? [EDGE[1], EDGE[1]] : EDGE
  }
  const ringOf = (level: number) => {
    const ring = level - top
    const [r0, r1] = around(ring)
    return { ring, r0, r1 }
  }
  const arcs = new Map<string, Arc>()
  const away = new Map<string, Arc>()
  const rings = Array.from({ length: count + 2 }, (): Arc[] => [])
  let kept: Arc | undefined
  for (const [id, arc] of spread(root, ringOf)) {
    const near = Math.max(-1, Math.min(arc.ring, count))
    if (near === arc.ring) {
      arcs.set(id, arc)
      rings[near + 1].push(arc)
    } else if (id === keep) kept = { ...arc, ...ringOf(top + near) }
    else away.set(id, arc)
  }
  // It comes last, so it lies on top of what else is there.
  if (kept) arcs.set(kept.id, kept)
  return { root, top, hub, edges, arcs, away, rings, kept }
}

// Binary search still checks the start, since a ring can have empty sectors.
function sliceAt(ring: Arc[], angle: number) {
  let lo = 0
  let hi = ring.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (ring[mid].a1 <= angle) lo = mid + 1
    else hi = mid
  }
  const slice = ring[lo]
  return slice && slice.a0 <= angle ? slice : undefined
}

/** Narrower than this many pixels, a slice has no room for sides. */
const NARROW = 48
/** How far outside of the thin ring still counts as on it. */
const SLACK = 0.05
/**
 * What a point means for something that is held there: the slice under it, or the one whose empty outside it is in.
 * `side` is -1 or 1 near the sides of that slice, for before and after it. `x` and `y` are from the middle, in pixels.
 * Most of a narrow slice takes it in. Only its inner end means beside, or there would be no room for both.
 * On a thin ring, `way` is where the wheel can go from there, 1 for down and -1 for back up, and `part` is what is there.
 */
export function aimAt(wheel: Wheel, x: number, y: number, radius: number): { id: string; side: -1 | 0 | 1; way?: -1 | 1; part?: string } | null {
  const r = Math.hypot(x, y) / radius
  if (r > OUTSIDE + SLACK) return null
  const a = (Math.atan2(x, -y) + TAU) % TAU
  let hit: Arc | undefined
  let past: Arc | undefined
  for (const ring of wheel.rings) {
    const arc = sliceAt(ring, a)
    if (!arc) continue
    if (arc.r0 > 1) past = arc
    else if (r >= arc.r0) hit = arc
  }
  const pinned = wheel.kept
  if (pinned && a >= pinned.a0 && a < pinned.a1) {
    // A pinned descendant shares the outer edge. Hover opens the next
    // level first, even when the descendant itself is being dragged.
    if (pinned.r0 > 1) past ??= pinned
    else if (r >= pinned.r0 && pinned.r0 >= (hit?.r0 ?? 0)) hit = pinned
  }
  // The whole middle belongs to the thin ring around it.
  if (!hit) return { id: wheel.root.id, side: 0, ...(wheel.top && { way: -1 }) }
  if (hit.ring < 0) return { id: hit.id, side: 0, way: -1, part: hit.id }
  if (past && r > 1) return { id: hit.id, side: 0, way: 1, part: past.id }
  const wide = (hit.a1 - hit.a0) * r * radius
  const from = (a - hit.a0) * r * radius
  if (((hit.a1 - hit.a0) * (hit.r0 + hit.r1) * radius) / 2 < NARROW) {
    const beside = r < hit.r0 + (hit.r1 - hit.r0) * 0.35
    return { id: hit.id, side: !beside ? 0 : from < wide / 2 ? -1 : 1 }
  }
  // A quarter of it, but in a wide one there is no need to go far.
  const zone = r > hit.r1 ? 0 : Math.min(24, wide / 4)
  return { id: hit.id, side: from < zone ? -1 : wide - from < zone ? 1 : 0 }
}

/** The whole project at once, for the small map: every level, all equally thick. */
export function overview(root: Node) {
  const count = Math.min(8, depthOf(root)) + 1
  const arcs = spread(root, (ring) => ({ ring, r0: (ring + 1) / count, r1: (ring + 2) / count }), count - 1)
  return { hub: 1 / count, arcs }
}

const fraction = (angle: number, a0: number, a1: number) => a0 === a1 ? Number(angle > a1) : (angle - a0) / (a1 - a0)
const squash = (angle: number, a0: number, a1: number) => Math.max(0, Math.min(TAU, fraction(angle, a0, a1) * TAU))

/** Resolve a whole run at once. When a column clears, every sibling shares the
 * same gap. Repeatedly searching the rest of the column makes that quadratic.
 */
function gapBeside(node: Node, other: Wheel, gaps: Map<Node, number | null>) {
  if (!gaps.has(node)) {
    const peers = node.parent!.children
    let first = node.sibling
    let last = first
    while (first > 0 && !other.arcs.has(peers[first - 1].id)) first--
    while (last + 1 < peers.length && !other.arcs.has(peers[last + 1].id)) last++
    const before = first > 0 ? other.arcs.get(peers[first - 1].id) : undefined
    const after = last + 1 < peers.length ? other.arcs.get(peers[last + 1].id) : undefined
    const angle = before?.a1 ?? after?.a0 ?? null
    for (let i = first; i <= last; i++) gaps.set(peers[i], angle)
  }
  return gaps.get(node)
}

/**
 * Where a slice comes from, or goes to, when it exists in only one of two wheels.
 * `other` is the wheel that lacks it. A level up or down closes it into the middle or past the edge,
 * zooming sweeps it around the circle, adding opens it between its neighbors, deleting closes that gap again.
 */
export function vanish(arc: Arc, home: Wheel, other: Wheel, gaps = new Map<Node, number | null>()): Arc {
  const there = other.away.get(arc.id)
  if (there) return { ...arc, a0: there.a0, a1: there.a1, r0: there.r0, r1: there.r1 }
  const zoom = home.arcs.get(other.root.id) ?? home.away.get(other.root.id)
  if (zoom) {
    if (arc.id === other.root.id) return { ...arc, a0: 0, a1: TAU, r0: 0, r1: other.hub }
    const a0 = squash(arc.a0, zoom.a0, zoom.a1)
    const a1 = squash(arc.a1, zoom.a0, zoom.a1)
    // What is around the new middle closes into it.
    const inner = arc.ring - zoom.ring - 1
    const edge = (i: number) => other.edges[Math.max(0, i)] ?? 1
    return { ...arc, a0, a1, r0: edge(inner), r1: edge(inner + 1) }
  }
  const node = findNode(home.root, arc.id)!
  // A deleted or added branch opens and closes as one piece.
  let top = node
  while (top.parent && top.parent !== home.root && !other.arcs.has(top.parent.id)) top = top.parent
  const gap = gapBeside(top, other, gaps)
  if (gap != null) return { ...arc, a0: gap, a1: gap }
  // An only child grows outward from its parent, or from the closest one around that which is there.
  const parent = (w: Wheel) => {
    for (let n = top.parent; n && n.id !== w.root.id; n = n.parent) if (w.arcs.has(n.id)) return w.arcs.get(n.id)!
    return { a0: 0, a1: TAU, r1: w.hub }
  }
  const [then, now] = [parent(home), parent(other)]
  const turn = (a: number) => now.a0 + fraction(a, then.a0, then.a1) * (now.a1 - now.a0)
  return { ...arc, a0: turn(arc.a0), a1: turn(arc.a1), r0: now.r1, r1: now.r1 }
}

/* Drawing */

const at = (r: number, angle: number) => `${(r * Math.sin(angle)).toFixed(2)} ${(-r * Math.cos(angle)).toFixed(2)}`

const GAP = 1.25
const ROUND = 3
export const ringInset = GAP
/** How thick the colored rim is, in pixels, with the gap around the slice. */
export const RIM = 5

type Shape = Pick<Arc, 'a0' | 'a1' | 'r0' | 'r1'>
/** The slice is drawn slightly inside its bounds; a round stroke of the same paint adds the corners back. */
export function arcShape(a: Shape, radius: number, most = { gap: GAP, round: ROUND }) {
  // Thin slices give up their gap and corners before they give up being visible.
  const thick = (a.a1 - a.a0) * ((a.r0 + a.r1) / 2) * radius
  const deep = (a.r1 - a.r0) * radius
  const gap = Math.min(most.gap, thick * 0.12)
  const round = Math.min(most.round, Math.max(Math.min(0.2, thick * 0.2), Math.min(thick * 0.3, deep * 0.45) - gap))
  return { path: arcPath(a, radius, gap + round), round }
}

/** A bar along the outer end of a slice, as thick as the one between two of them, right over its rim. Around the middle it's a whole ring. */
export function capShape({ a0, a1, r1 }: Omit<Shape, 'r0'>, radius: number) {
  const far = r1 * radius - 0.5
  const near = far - 3
  if (a1 - a0 >= TAU - 1e-6) return arcPath({ a0, a1, r0: near / radius, r1: far / radius }, radius, 0)
  const inset = Math.min(3 / far, (a1 - a0) * 0.2)
  const [from, to] = [a0 + inset, a1 - inset]
  const big = to - from > Math.PI ? 1 : 0
  return `M${at(far, from)}A${far} ${far} 0 ${big} 1 ${at(far, to)}A1.5 1.5 0 0 1 ${at(near, to)}A${near} ${near} 0 ${big} 0 ${at(near, from)}A1.5 1.5 0 0 1 ${at(far, from)}Z`
}

function arcPath(a: Shape, radius: number, inset: number) {
  const r0 = a.r0 * radius + (a.r0 ? inset : 0)
  const r1 = a.r1 * radius - inset
  const span = a.a1 - a.a0
  if (r1 <= r0 || span <= 0) return ''
  if (span >= TAU - 1e-6) {
    const ring = (r: number, sweep: 0 | 1) =>
      `M${at(r, 0)}A${r} ${r} 0 0 ${sweep} ${at(r, Math.PI)}A${r} ${r} 0 0 ${sweep} ${at(r, 0)}Z`
    return ring(r1, 1) + (r0 > 0 ? ring(r0, 0) : '')
  }
  // The gap is the same width in pixels at every radius.
  const lean = (r: number) => Math.asin(Math.min(1, inset / Math.max(r, inset)))
  let inner = r0
  if (span < Math.PI) inner = Math.max(r0, inset / Math.sin(span / 2) + 0.5)
  if (inner >= r1) return ''
  const o0 = a.a0 + lean(r1)
  const o1 = a.a1 - lean(r1)
  const i0 = a.a0 + lean(inner)
  const i1 = Math.max(i0, a.a1 - lean(inner))
  const big = (from: number, to: number) => (to - from > Math.PI ? 1 : 0)
  return `M${at(r1, o0)}A${r1} ${r1} 0 ${big(o0, o1)} 1 ${at(r1, o1)}L${at(inner, i1)}A${inner} ${inner} 0 ${big(i0, i1)} 0 ${at(inner, i0)}Z`
}

/* Movement */

interface Name {
  label: Label | null
  /** How far it sits from the middle of its ring. */
  shift: number
  /** How much of it can be seen. */
  ink: number
  /** Only while it comes or goes: the radius it was made for. Below that, it shrinks with the wheel. */
  at?: number
}
/** One slice at one moment. */
export interface Look extends Arc, Name {
  /** Only on its way out: the last wheel it was part of. */
  home?: Wheel
}
/** Everything drawn at one moment. */
export interface Picture {
  wheel: Wheel
  radius: number
  edges: number[]
  slices: Map<string, Look>
  middle: Name & { node: Node }
}

/** The wheel when nothing moves, with every name fitted for this radius. */
export function atRest(wheel: Wheel, radius: number, measure: Measure): Picture {
  const slices = new Map<string, Look>()
  for (const [id, arc] of wheel.arcs) {
    const thin = isThin(arc)
    // A name keeps off the rim.
    const label = thin ? null : labelFor(arc.title, { ...arc, r1: arc.r1 - (arc.rim * RIM) / radius }, radius, measure)
    slices.set(id, { ...arc, progress: thin ? 0 : arc.progress, label, shift: label ? label.r - (arc.r0 + arc.r1) / 2 : 0, ink: 1 })
  }
  const label = hubLabel(wheel.root.title, wheel.hub * radius, measure)
  return { wheel, radius, edges: wheel.edges, slices, middle: { node: wheel.root, label, shift: 0, ink: 1 } }
}

/** Where everything starts from, which can be halfway through something else, and where it goes. */
export function depart(now: Picture, goal: Picture, held: boolean): [Picture, Picture] {
  const from = { ...now, slices: new Map(now.slices) }
  const to = { ...goal, slices: new Map(goal.slices) }
  // What you type or drag shows at once. There is nothing to catch up on.
  const typed = <T extends Name>(a: T, b: T, changed: boolean): T => (changed ? { ...a, label: b.label, shift: b.shift } : a)
  const was = { ...now.wheel, hub: now.edges[0], edges: now.edges, arcs: now.slices }
  const entering = new Map<Node, number | null>()
  const leaving = new Map<Node, number | null>()
  for (const [id, b] of goal.slices) {
    const a = now.slices.get(id)
    if (a) from.slices.set(id, { ...typed(a, b, a.title !== b.title), progress: held ? b.progress : a.progress })
    else {
      from.slices.set(id, { ...b, ...vanish(b, goal.wheel, was, entering), label: null, ink: 0 })
    }
  }
  for (const [id, a] of now.slices) {
    if (goal.slices.has(id)) continue
    const home = a.home ?? now.wheel
    to.slices.set(id, { ...a, ...vanish(home.arcs.get(id)!, home, goal.wheel, leaving), label: null, home })
  }
  const [a, b] = [now.middle, goal.middle]
  from.middle = typed(a, b, a.node.id === b.node.id && a.node.title !== b.node.title)
  return [from, to]
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k
/** As good as var(--ease). */
const ease = (t: number) => 1 - (1 - t) ** 4
const numbers = ['a0', 'a1', 'r0', 'r1', 'progress', 'rim'] as const
const sameName = (a: Label | null, b: Label | null) =>
  a === b ||
  (!!a && !!b && a.tilt === b.tilt && a.size === b.size && a.strong === b.strong && a.share === b.share && a.lines.join('\n') === b.lines.join('\n'))

export function between(from: Picture, to: Picture, t: number): Picture {
  const k = ease(t)
  /** A name that keeps its layout rides along. Otherwise the old one fades first, then the new one appears. */
  const swap = <T extends Name>(a: T, b: T, room = 1): T => {
    if (sameName(a.label, b.label))
      return { ...b, label: a.label, shift: mix(a.shift, b.shift, k), ink: mix(a.ink, 1, t), at: a.at && mix(a.at, to.radius, k) }
    const half = 0.3
    // A slice that closes takes its name along, before it would lie across the others.
    if (a.label && t < half)
      return { ...a, ink: a.ink * Math.max(0, Math.min(1 - t / half, 1 - (1 - room) * 1.6)), at: a.at ?? from.radius }
    const u = Math.max(0, (t - half) / (1 - half))
    return { ...b, ink: u * (2 - u), at: to.radius }
  }
  const slices = new Map<string, Look>()
  for (const [id, b] of to.slices) {
    const a = from.slices.get(id)!
    // A rim that goes away keeps its color until it's gone.
    const arc = { ...b, priority: b.priority || a.priority }
    for (const n of numbers) arc[n] = mix(a[n], b[n], k)
    const room = Math.min(
      a.a1 > a.a0 ? (arc.a1 - arc.a0) / (a.a1 - a.a0) : 1,
      a.r1 > a.r0 ? (arc.r1 - arc.r0) / (a.r1 - a.r0) : 1,
    )
    const { label, shift, ink, at } = swap<Name>(a, b, room)
    slices.set(id, { ...arc, label, shift, ink, at })
  }
  // Rings that come or go do it at the rim.
  const count = Math.max(from.edges.length, to.edges.length)
  const edges = Array.from({ length: count }, (_, i) => mix(from.edges[i] ?? 1, to.edges[i] ?? 1, k))
  return { ...to, edges, slices, middle: swap(from.middle, to.middle) }
}

/** Whether there is anything to see between the two. */
export const alike = (from: Picture, to: Picture) =>
  sameName(from.middle.label, to.middle.label) && from.middle.ink === 1 &&
  [...to.slices].every(([id, b]) => {
    const a = from.slices.get(id)!
    return a.ink === 1 && a.shift === b.shift && sameName(a.label, b.label) && numbers.every((n) => a[n] === b[n])
  })
