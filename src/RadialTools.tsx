import { useApi } from './api'
import { tr } from './language'
import { displayKey } from './shortcuts'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Trash2 } from 'lucide-react'
import { OUTSIDE, findNode, type Node } from './radialLayout'

/** What it is, in a word. */
export const wordFor = (node: Node) => (node.parent?.kind === 'task' ? 'subtask' : node.kind)
/** What goes inside of it. */
export const within = { list: 'column', column: 'task', task: 'subtask' } as const

/** The full name of what the pointer is on, and what it is. It moves by itself, so the wheel is never drawn again for it. */
export function Tip({ host, tree, root }: { host: RefObject<HTMLDivElement | null>; tree: Node; root: Node }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const view = host.current!
    const tip = ref.current!
    const [name, share] = tip.children
    let over: string | undefined
    let timer = 0
    const show = (on: boolean) => {
      clearTimeout(timer)
      tip.classList.toggle('on', on)
    }
    const move = (e: PointerEvent) => {
      const { slice, part } = (e.target as Element).closest<HTMLElement>('[data-slice], [data-part]')?.dataset ?? {}
      const id = slice ?? part
      // The middle says its own name.
      const node = slice === root.id ? null : findNode(tree, id ?? null)
      if (node && id !== over) {
        const word = tr(wordFor(node))
        name.textContent = node.title
        // A task shows its progress as a fill, and the number once it is open. The two never wrap in between.
        share.textContent = word[0].toUpperCase() + word.slice(1) + (node.share ? `\u00a0·\u00a0${node.progress}%` : '')
      }
      // Above the pointer, or below it at the top edge. Never under it.
      const { left, top, width } = view.getBoundingClientRect()
      const x = Math.max(8, Math.min(e.clientX - left - tip.offsetWidth / 2, width - tip.offsetWidth - 8))
      const y = e.clientY - top - tip.offsetHeight - 12
      tip.style.translate = `${Math.round(x)}px ${Math.round(y < 8 ? e.clientY - top + 22 : y)}px`
      if (id === over) return
      over = id
      clearTimeout(timer)
      // Once it shows, it goes straight to the next slice. The gap between the two doesn't end it.
      const on = tip.matches('.on')
      if (!!node !== on) timer = window.setTimeout(show, node ? 350 : 90, !!node)
    }
    const hide = () => {
      over = undefined
      show(false)
    }
    const off = new AbortController()
    const { signal } = off
    view.addEventListener('pointermove', move, { signal })
    view.addEventListener('pointerleave', hide, { signal })
    for (const end of ['pointerdown', 'wheel', 'keydown']) view.addEventListener(end, hide, { signal, passive: true })
    return () => {
      off.abort()
      hide()
    }
  }, [tree, root])
  return <div ref={ref} className="tip" aria-hidden><span /><kbd /></div>
}

/* The buttons on the arc. Each icon is a small piece of the wheel. */

const onArc = (r: number, a: number) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`
const glyph = (a: number, r0: number, r1: number) =>
  `M${onArc(r1, -a)}A${r1} ${r1} 0 0 1 ${onArc(r1, a)}L${onArc(r0, a)}A${r0} ${r0} 0 0 0 ${onArc(r0, -a)}Z`
/** The left or right half of one, with a gap down the middle that is as wide at the top as at the bottom. */
const half = (a: number, r0: number, r1: number, gap: number) =>
  `M${onArc(r1, gap / r1)}A${r1} ${r1} 0 0 ${a > 0 ? 1 : 0} ${onArc(r1, a)}L${onArc(r0, a)}A${r0} ${r0} 0 0 ${a > 0 ? 0 : 1} ${onArc(r0, gap / r0)}Z`
function BesideIcon() {
  return (
    <svg width="26" height="26" viewBox="-13 -38.4 26 26" strokeLinejoin="round" strokeWidth="1.6">
      <path d={half(-0.36, 18, 34, -1.3)} className="ghosted" />
      <path d={half(0.36, 18, 34, 1.3)} className="fresh" />
      <path d="M2.9 -25.7h4.8M5.3 -28.1v4.8" className="mark" />
    </svg>
  )
}
function InsideIcon() {
  return (
    <svg width="26" height="26" viewBox="-13 -32 26 26" strokeLinejoin="round" strokeWidth="1.6">
      <path d={glyph(0.42, 9, 14.5)} className="ghosted" />
      <path d={glyph(0.42, 17, 29)} className="fresh" />
      <path d="M-2.4 -23h4.8M0 -25.4v4.8" className="mark" />
    </svg>
  )
}

/** It stays a moment longer when it isn't needed, so it can fade. */
function Tool({ at, on = true, above, label, hint, icon, run }: {
  /** Its place on the arc: before, at, or after the middle. */
  at: number
  on?: boolean
  /** Its words go above it instead of beside it. */
  above: boolean
  label: string
  hint: string
  icon: ReactNode
  run: () => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  const [here, setHere] = useState(on)
  if (on && !here) setHere(true)
  // On its way out it still says what it was for.
  const [said, setSaid] = useState(label)
  if (on && said !== label) setSaid(label)
  useEffect(() => {
    // Gone once it has faded, or at once if it never got to show.
    if (here && !on) Promise.all(ref.current!.getAnimations().map((a) => a.finished)).then(() => setHere(false), () => {})
  }, [here, on])
  if (!here) return null
  return (
    <button ref={ref} className={'arc-button' + (above ? ' above' : '')} aria-label={said} inert={!on} style={{ '--spot': at } as CSSProperties} onClick={run}>
      {icon}
      <span className="tip">{said} <kbd>{hint}</kbd></span>
    </button>
  )
}

/** One button in two halves: the inner one brings everything in, for one level further down, and the outer one takes it back out. */
function Levels({ at, up, down, go }: { at: number; up: boolean; down: boolean; go: (by: 1 | -1) => void }) {
  const { keys } = useApi()
  const halves = [
    { by: -1, name: 'outer', label: tr('One level up'), hint: displayKey(keys.levelUp), on: up },
    { by: 1, name: 'inner', label: tr('One level down'), hint: displayKey(keys.levelDown), on: down },
  ] as const
  return (
    <div className="arc-button levels" style={{ '--spot': at } as CSSProperties}>
      <div className="halves">
        {halves.map(({ by, name, label, on }) => (
          <button key={name} className={name} aria-label={label} disabled={!on} onClick={() => go(by)}>
            <svg width="24" height="16" viewBox="-12 -16 24 16" strokeLinejoin="round" strokeWidth="1.6"><path d="M-9.6 -2H9.6L0 -11.6Z" /></svg>
          </button>
        ))}
      </div>
      {halves.map(({ name, label, hint }) => <span key={name} className={'tip ' + name}>{label} <kbd>{hint}</kbd></span>)}
    </div>
  )
}

/** How far from the middle the buttons are, how far apart, and how many steps it is from the middle one to the last one. */
const reachOf = (radius: number) => radius * OUTSIDE + 31
const STEP = 56
const LAST = 1.55
/** Upper right, but never cut off at the top or the right. Without enough room they move closer together. */
function arrange(width: number, height: number, radius: number) {
  const reach = reachOf(radius)
  // Room for half a button at the top, and for half of the bigger one at the right.
  const [high, wide] = [(height / 2 - 22) / reach, (width / 2 - 26) / reach]
  const right = Math.asin(Math.min(1, wide))
  // With enough room above the wheel, they can go on past its top.
  const top = high < 1 ? Math.acos(high) : -right
  const step = Math.min(STEP, ((right - top) * reach) / (LAST * 2))
  const ends = (LAST * step) / reach
  return { step, lean: Math.min(Math.max(Math.PI / 4, top + ends), right - ends) }
}

export function RadialTools({ size, radius, settled, current, isRoot, top, lowest, addBeside, addInside, remove, go }: {
  size: { w: number; h: number; rest: number }
  radius: number
  settled: number
  current: Node
  isRoot: boolean
  top: number
  lowest: number
  addBeside: (node: Node) => void
  addInside: (node: Node) => void
  remove: (node: Node) => void
  go: (by: number) => void
}) {
  const { keys, place } = useApi()
  const canDelete = !isRoot && (current.kind !== 'column' || place(current.id).list.defaultSectionId !== current.id)
  const reach = reachOf(radius)
  const { step, lean } = arrange(size.rest, size.h, settled)
  // Beside a note in a small window, the first button has no room for its words on the left.
  const above = size.w / 2 + Math.sin(lean - (LAST * step) / reach) * reach < 200

  return (
    <div
      className="arc-tools"
      style={{
        left: size.w / 2, top: size.h / 2, '--half': size.w / 2 + 'px', '--reach': reach + 'px', '--lean': lean + 'rad', '--spread': step / reach + 'rad',
      } as CSSProperties}
    >
      <svg width={reach} height={reach} viewBox={`0 ${-reach} ${reach} ${reach}`} aria-hidden>
        <defs>
          <linearGradient id="arc-fade" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0.22" stopColor="currentColor" stopOpacity="0" />
            <stop offset="0.42" stopColor="currentColor" />
            <stop offset="0.58" stopColor="currentColor" />
            <stop offset="0.78" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`M0 ${1 - reach}A${reach - 1} ${reach - 1} 0 0 1 ${reach - 1} 0`} fill="none" stroke="url(#arc-fade)" strokeWidth="1.5" />
      </svg>
      <Tool at={-LAST} on={!isRoot} above={above} label={tr('Add {what} beside', { what: tr(wordFor(current)) })} hint={displayKey(keys.addBeside)} icon={<BesideIcon />} run={() => addBeside(current)} />
      <Tool at={-0.55} above={above} label={current.kind === 'list' ? tr('Add column') : tr('Add {what} inside', { what: tr(within[current.kind]) })} hint={displayKey(keys.addInside)} icon={<InsideIcon />} run={() => addInside(current)} />
      <Tool at={0.45} on={canDelete} above={above} label={tr('Delete')} hint={displayKey(keys.removeSlice)} icon={<Trash2 size={18} strokeWidth={1.8} />} run={() => remove(current)} />
      {/* It closes the gap when there is nothing to delete. */}
      <Levels at={canDelete ? LAST : 0.55} up={top > 0} down={top < lowest} go={go} />
    </div>
  )
}
