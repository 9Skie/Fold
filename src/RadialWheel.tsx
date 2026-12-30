import { memo, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef } from 'react'
import { flushSync } from 'react-dom'
import { useApi } from './api'
import { tr } from './language'
import { calm, fadeAway } from './motion'
import {
  RIM, TAU, alike, arcShape, atRest, between, capShape, depart, overview, ringInset,
  type Look, type Node, type Picture, type Wheel,
} from './radialLayout'

const canvas = document.createElement('canvas').getContext('2d')!
const widths = new Map<string, number>()
/** Measured at the size and weight it's drawn in. */
function measure(text: string, size: number, strong: boolean) {
  const key = size + (strong ? 'b' : ' ') + text
  let w = widths.get(key)
  if (w === undefined) {
    canvas.font = `${strong ? 620 : 510} ${size}px -apple-system, system-ui, sans-serif`
    // Typed titles and different panel widths can otherwise accumulate for the life of the app.
    if (widths.size >= 8192) widths.clear()
    widths.set(key, (w = canvas.measureText(text).width))
  }
  return w
}

/** How long the wheel takes to change. */
export const PACE = 280
/** Adding, deleting, reprioritizing, finishing and zooming all move the same way, each from what is on screen. */
function useMorph(goal: Picture, radius: number, settled: number) {
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const state = useRef({ goal, now: goal, frame: 0 })
  useLayoutEffect(() => {
    const s = state.current
    if (s.goal === goal) return
    // The light follows the slider exactly. Progress that changes by itself glides.
    const held = !!document.querySelector('.progress input:is(:active, :focus-visible)')
    const [from, to] = depart({ ...s.now, radius }, { ...goal, radius: settled }, held)
    const length = calm() || alike(from, to) ? 0 : PACE
    const begin = performance.now()
    const step = (time: number) => {
      const t = length ? Math.min(1, Math.max(0, (time - begin) / length)) : 1
      s.now = t < 1 ? between(from, to, t) : goal
      s.frame = t < 1 ? requestAnimationFrame((time) => flushSync(() => step(time))) : 0
      redraw()
    }
    cancelAnimationFrame(s.frame)
    s.goal = goal
    step(begin)
  }, [goal])
  useEffect(() => () => cancelAnimationFrame(state.current.frame), [])
  return state.current.now
}

/** There can be hundreds, so each is only drawn again when something about it changed. */
const Slice = memo(function Slice({ id, name, ring, radius, label, shift, ink, at = radius, selected, leaving, lifted, ...arc }: Look & {
  /** Its title and progress. None on its way out, so nothing finds it. */
  name?: string
  radius: number
  selected: boolean
  leaving: boolean
  lifted: boolean
}) {
  const paint = useId()
  const { path, round } = arcShape(arc, radius)
  if (!path) return null
  const mid = (arc.a0 + arc.a1) / 2
  const [near, far] = [arc.r0 * radius, arc.r1 * radius]
  const rim = far - arc.rim * Math.min(RIM, (far - near) * 0.45)
  const done = near + (rim - near) * (arc.progress / 100)
  const r = ((arc.r0 + arc.r1) / 2 + shift) * radius
  const count = label ? label.lines.length + Number(!!label.share) : 0
  const row = (i: number) => (i - (count - 1) / 2) * label!.size * 1.25
  const turn = label?.tilt == null ? 0 : (mid * 180) / Math.PI + label.tilt
  return (
    <g
      className={'slice p' + arc.priority + (selected ? ' selected' : '') + (leaving ? ' leaving' : '') + (lifted ? ' lifted' : '')}
      data-slice={name && id}
      data-task={name && arc.kind === 'task' ? id : undefined}
      data-kind={arc.kind}
      data-unsorted={arc.unsorted || undefined}
      data-ring={Math.min(ring, 3)}
      role="treeitem"
      aria-selected={selected}
      aria-label={name}
    >
      {/* Each color ends within a pixel, so its edge is smooth. */}
      <radialGradient id={paint} gradientUnits="userSpaceOnUse" cx="0" cy="0" r={far}>
        <stop offset={(done - 0.4) / far} className="full" />
        <stop offset={(done + 0.4) / far} className="rest" />
        {arc.rim > 0 && <stop offset={(rim - 0.4) / far} className="rest" />}
        {arc.rim > 0 && <stop offset={(rim + 0.4) / far} className="rim" />}
      </radialGradient>
      <path d={path} fill={`url(#${paint})`} stroke={`url(#${paint})`} strokeWidth={round * 2} strokeLinejoin="round" />
      {label && ink > 0 && (
        <text
          className={label.strong ? 'strong' : undefined}
          transform={`translate(${r * Math.sin(mid)} ${-r * Math.cos(mid)}) rotate(${turn}) scale(${Math.min(1, radius / at)})`}
          fontSize={label.size}
          opacity={ink}
        >
          {label.lines.map((line, i) => (
            <tspan key={i} x={0} y={row(i)}>{line}</tspan>
          ))}
          {label.share && <tspan className="share" x={0} y={row(count - 1)}>{Math.round(arc.progress)}%</tspan>}
        </text>
      )}
    </g>
  )
})

function accessibleName(item: Pick<Look, 'title' | 'kind' | 'progress' | 'share' | 'unsorted'>) {
  if (item.kind === 'task' || item.share) return `${item.title}, ${item.progress}%`
  return `${item.title}, ${tr(item.unsorted ? 'excluded from list progress' : item.kind)}`
}

/** The wheel itself. While it moves, only this is drawn again. */
export function Disc({ wheel, radius, settled, selected, carried }: {
  wheel: Wheel
  radius: number
  settled: number
  selected?: string
  carried: ReadonlySet<string>
}) {
  // Fit for the final width in small steps, instead of relabeling every frame of a resize.
  const fit = Math.floor(settled / 8) * 8
  const goal = useMemo(() => atRest(wheel, fit, measure), [wheel, fit])
  const { leaving, selection } = useApi()
  const { slices, edges, middle } = useMorph(goal, radius, settled)
  const { root, arcs } = goal.wheel
  const { lines, size } = middle.label!
  const high = size * 1.25
  const hub = edges[0] * radius - ringInset
  const band = RIM - ringInset
  return (
    <>
      {edges.slice(1).reverse().map((r, i) => <circle key={i} className="ring" r={r * radius - ringInset} />)}
      {[...slices.values()].sort((a, b) => b.ring - a.ring).map((look) => {
        const arc = arcs.get(look.id)
        return (
          <Slice
            key={look.id}
            {...look}
            radius={radius}
            name={arc && accessibleName(arc)}
            selected={!!arc && (look.id === selected || selection.ids.has(look.id))}
            lifted={carried.has(look.id)}
            // Not when zooming: fading hundreds at once costs frames, and they close too fast to tell.
            leaving={arc ? leaving.has(look.id) : look.home?.root.id === root.id}
          />
        )
      })}
      <g
        className={'hub p' + root.priority + ((root.id === selected || selection.ids.has(root.id)) ? ' selected' : '')}
        data-slice={root.id}
        data-task={root.kind === 'task' ? root.id : undefined}
        data-kind={root.kind}
        data-unsorted={root.unsorted || undefined}
        role="treeitem"
        aria-selected={(root.id === selected || selection.ids.has(root.id))}
        aria-label={accessibleName(root)}
      >
        <circle className="disc" r={hub} />
        {root.priority > 0 && <circle className="rim" r={hub - band / 2} strokeWidth={band} />}
        <g opacity={middle.ink} transform={`scale(${Math.min(1, radius / (middle.at ?? radius))})`}>
          <text fontSize={size} className="name">
            {lines.map((line, i) => <tspan key={i} x={0} y={(i - (lines.length - 1 + Number(middle.node.share)) / 2) * high + 1}>{line}</tspan>)}
          </text>
          {middle.node.share && <text fontSize={Math.min(12.5, size)} className="share" y={lines.length && (lines.length / 2) * high + 3}>{middle.node.progress}%</text>}
        </g>
        <path className="cap" d={capShape({ a0: 0, a1: TAU, r1: edges[0] }, radius)} />
      </g>
    </>
  )
}

/** The small map in the corner: its radius, and how far its middle is from both edges. */
export const MAP = 42
export const CORNER = 14 + MAP
/** The whole project in small. What has a full ring on the wheel is light, and what is selected is white. */
export const Overview = memo(function Overview({ tree, wheel, selected, label }: { tree: Node; wheel: Wheel; selected?: string; label: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  const size = MAP
  const { hub, parts } = useMemo(() => {
    const { hub, arcs } = overview(tree)
    return { hub, parts: [...arcs.values()].map((arc) => ({ id: arc.id, ...arcShape(arc, size, { gap: 0.5, round: 0.7 }) })) }
  }, [tree])
  const inside = useMemo(() => {
    const full = [...wheel.arcs.values()].filter((arc) => arc.ring >= 0 && arc.r0 < 1)
    return new Set([wheel.root.id, ...full.map((arc) => arc.id)])
  }, [wheel])
  useLayoutEffect(() => () => fadeAway(ref.current!), [])
  return (
    <button ref={ref} className="map" aria-label={label}>
      <svg width={size * 2} height={size * 2} viewBox={`${-size} ${-size} ${size * 2} ${size * 2}`}>
        <circle r={size} className="back" />
        <circle r={hub * size - 0.5} className={tree.id === selected ? 'current' : inside.has(tree.id) ? 'inside' : undefined} data-part={tree.id} />
        {parts.map(({ id, path, round }) => (
          <path
            key={id}
            d={path}
            strokeWidth={round * 2}
            className={id === selected ? 'current' : inside.has(id) ? 'inside' : undefined}
            data-part={id}
          />
        ))}
      </svg>
    </button>
  )
})
