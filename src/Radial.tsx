import { useRadialDrag } from './useRadialDrag'
import { useTaskOrder } from './useTaskSelection'
import { actionFor } from './shortcuts'
import {
  useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent,
} from 'react'
import { flushSync } from 'react-dom'
import type { List, Section, Task } from './model'
import { useApi } from './api'
import { tr } from './language'
import { MAX_RINGS, OUTSIDE, deepest, findNode, layoutWheel, pathTo, radialTree, type Node } from './radialLayout'
import { CORNER, MAP, Disc, Overview } from './RadialWheel'
import { RadialTools, Tip, within, wordFor } from './RadialTools'
import './radial.css'

type Click = { target: EventTarget | null; timeStamp: number; clientX: number; clientY: number }

/** How much more room there will be once the panel or the sidebar has stopped sliding. */
function toCome(track: Element) {
  const slide = track.getAnimations().find((a) => a instanceof CSSTransition && a.transitionProperty === 'width')
  const end = (slide?.effect as KeyframeEffect | undefined)?.getKeyframes().at(-1)?.width
  return end ? track.getBoundingClientRect().width - parseFloat(String(end)) : 0
}
/** As big as it can be, clear of the edges and of the map, with the thin ring around it. */
const radiusIn = (width: number, height: number) =>
  Math.max(60, Math.min(Math.min(width, height) / 2 - 10, Math.hypot(width / 2 - CORNER, height / 2 - CORNER) - MAP - 6) / OUTSIDE)

export function Radial({ list, sections, tasks }: { list: List; sections: Section[]; tasks: Task[] }) {
  const api = useApi()
  const host = useRef<HTMLDivElement>(null)
  /** The part you can see, the width the wheel is made for, now and once everything has stopped sliding, and how far that is. */
  const [size, setSize] = useState({ w: 0, h: 0, now: 0, rest: 0, left: 0 })
  /** What was put in the middle, with everything around it, from the project on. */
  const [path, setPath] = useState<string[]>([])
  /** How many levels down the first full ring is. */
  const [level, setLevel] = useState(0)
  /** What was open when the wheel last moved to show it. */
  const [shown, setShown] = useState<string | null>(null)
  /** `open` is what was open before it. */
  const click = useRef({ id: '', time: 0, x: 0, y: 0, open: null as string | null })
  const later = useRef(0)

  const tree = useMemo(() => radialTree(list, sections, tasks, api.groups), [list, sections, tasks, api.groups])
  // Once it's finished or deleted, what was around it takes its place.
  const middle = tree.index.byId.get(path.findLast((id) => tree.index.byId.has(id)) ?? tree.id)!
  // What is open is always on the wheel. Opening something else from the panel can make it show more again.
  const opened = findNode(tree, api.selected)
  let root = middle
  while (opened && root.parent && !findNode(root, opened.id)) root = root.parent
  const center = (node: Node) => {
    setPath(pathTo(node).map((n) => n.id))
    setLevel(0)
  }
  if (root !== middle) center(root)
  // And what you open gets a full ring, however deep it is. From there the arrows can go on.
  if ((opened?.id ?? null) !== shown) {
    setShown(opened?.id ?? null)
    const down = opened ? opened.depth - root.depth : 0
    if (down) setLevel((now) => Math.max(down - MAX_RINGS, Math.min(root === middle ? now : 0, down - 1)))
  }
  const lowest = deepest(root)
  const top = Math.min(level, lowest)
  // What the buttons and the keys are about. With nothing open, that's the middle.
  const current = opened ?? root
  const isRoot = current === root

  const all = useMemo(() => layoutWheel(root, top), [root, top])
  const hidden = isRoot || all.arcs.has(current.id) ? undefined : current.id
  const wheel = useMemo(() => (hidden ? layoutWheel(root, top, hidden) : all), [all, hidden])
  useTaskOrder(() => root.index.order
    .filter((node) => node.kind === 'task' && (node === root || wheel.arcs.has(node.id)))
    .map((node) => node.id))
  const radius = radiusIn(size.now, size.h)
  const settled = radiusIn(size.rest, size.h)
  const { grab, pressed, line, cap, carried } = useRadialDrag(host, wheel, radius, setLevel, later)
  useLayoutEffect(() => {
    if (api.selection.ids.size) clearTimeout(later.current)
  }, [api.selection.ids])

  useLayoutEffect(() => {
    const el = host.current!
    const [stage, side, panel] = [el.closest('.stage')!, ...['.side-track', '.panel-track'].map((track) => document.querySelector(track)!)]
    const measureView = () => {
      const { width: w, height: h } = el.getBoundingClientRect()
      const [a, b] = [toCome(side), toCome(panel)]
      // It is always as big as it can be beside an open panel. So the panel can move it, but never changes its size.
      const open = parseFloat(getComputedStyle(panel).getPropertyValue('--panel'))
      const beside = Math.max(280, stage.getBoundingClientRect().width + a - open)
      // In a small window that would be too little. The smaller it gets, the more it takes what there is.
      const rest = beside + (w + a + b - beside) * Math.min(1, Math.max(0, (400 - beside) / 60))
      const left = Math.abs(a) + Math.abs(b)
      // Whatever slides takes it along at the same pace.
      setSize((last) => {
        const now = last.h && left ? rest + (last.now - rest) * Math.min(1, left / (last.left || left)) : rest
        return { w, h, now, rest, left }
      })
    }
    measureView()
    // Drawn within the same frame, so the wheel never trails behind the panel.
    const watch = new ResizeObserver(() => flushSync(measureView))
    watch.observe(el)
    // The keys work from the start. Unless you're typing.
    if (!document.activeElement?.matches('input, textarea, [contenteditable="true"]')) el.focus({ preventScroll: true })
    return () => {
      watch.disconnect()
      clearTimeout(later.current)
    }
  }, [])

  const go = (by: number) => {
    api.selection.clear()
    setLevel(Math.max(0, Math.min(top + by, lowest)))
  }
  /** Whether there is more around it than what is in the middle now. */
  const further = root !== tree || top > 0
  const zoom = (node: Node) => {
    api.selection.clear()
    center(node)
    // What is open stays open, unless it isn't on the wheel anymore.
    if (opened && !findNode(node, opened.id)) api.open(null)
  }
  // Called what it is until you name it, so a task in a column never passes for another column.
  const addInside = (node: Node) => {
    const name = tr('Untitled {what}', { what: tr(within[node.kind]) })
    const id =
      node.kind === 'list' ? api.addColumn(list.id, name)
      : node.kind === 'column' ? api.addTask(node.id, name, { first: true })
      : api.addTask(sectionOf(node), name, { parentId: node.id })
    if (id) api.open(id, true)
  }
  const addBeside = (node: Node) => {
    const name = tr('Untitled {what}', { what: tr(wordFor(node)) })
    const id =
      node.kind === 'column'
        ? api.addColumn(list.id, name, node.id)
        : api.addTask(sectionOf(node), name, { parentId: node.parent!.kind === 'task' ? node.parent!.id : null, after: node.id })
    if (id) api.open(id, true)
  }
  const remove = (node: Node) => {
    api.trash(node.id)
    host.current!.focus()
  }
  const sectionOf = (node: Node) => api.taskById.get(node.id)!.sectionId

  /** Whether this is the second half of a double-click. */
  const isSecond = (e: Click) => e.timeStamp - click.current.time < 380 && Math.hypot(e.clientX - click.current.x, e.clientY - click.current.y) < 6
  const pick = (e: Click) => {
    const at = e.target as Element
    clearTimeout(later.current)
    const now = { time: e.timeStamp, x: e.clientX, y: e.clientY, open: api.selected }
    // The panel sliding open moves the wheel, so the second click counts for whatever the first one hit.
    if (isSecond(e)) {
      const last = click.current
      click.current = { ...last, time: 0 }
      const node = findNode(root, last.id)
      if (!node) return
      if (node !== root) return zoom(node)
      // From the middle it's straight back to everything. If that was a slow one, the panel it opened closes again.
      if (further) api.open(last.open)
      return zoom(tree)
    }
    if (at.closest('.arc-tools')) return
    if (at.closest('.map')) {
      click.current = { id: '', ...now }
      zoom(findNode(tree, at.closest<HTMLElement>('[data-part]')?.dataset.part ?? null) ?? tree)
      return host.current!.focus({ preventScroll: true })
    }
    const id = at.closest<HTMLElement>('[data-slice]')?.dataset.slice ?? null
    // Pressed on a slice and let go beside it. That is no click on nothing.
    if (!id && pressed.current) return
    click.current = { id: id ?? '', ...now }
    // The middle waits for a second click, unless there is nowhere to go back to.
    if (id === root.id && further) later.current = window.setTimeout(api.open, 240, id)
    // A click on nothing closes what is open.
    else api.open(id)
    host.current!.focus({ preventScroll: true })
  }

  // By the second click the panel, or a button on the arc, can have slid in under the pointer. It isn't meant for them, so they never get it.
  const elsewhere = useEffectEvent((e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || !click.current.id || !isSecond(e) || (e.target as Element).closest('[data-slice]')) return
    e.stopPropagation()
    if (e.type !== 'pointerdown') e.preventDefault()
    if (e.type === 'click') pick(e)
  })
  useEffect(() => {
    const types = ['pointerdown', 'mousedown', 'click'] as const
    for (const type of types) window.addEventListener(type, elsewhere, true)
    return () => types.forEach((type) => window.removeEventListener(type, elsewhere, true))
  }, [])

  const key = (e: KeyboardEvent | globalThis.KeyboardEvent) => {
    const action = actionFor(api.keys, e, 'Radial')
    if (!action && e.key !== 'Escape') return
    const arrow = action === 'parent' || action === 'child' || action === 'previousSlice' || action === 'nextSlice'
    if (carried.size) return e.preventDefault()
    clearTimeout(later.current)
    // Holding a key only moves around. It never adds, finishes or deletes one task after another.
    if (e.repeat && !arrow) return e.preventDefault()
    if (e.key === 'Escape' && !api.selected && further) {
      e.preventDefault()
      return zoom(tree)
    }
    const node = current
    const peers = isRoot ? root.children : node.parent!.children
    const turn = (by: number) => api.open(peers[(node.sibling + by + peers.length) % peers.length].id)
    if (arrow && isRoot) {
      // From the middle, any arrow steps out onto the wheel.
      if (peers.length) api.open(peers.at(action === 'previousSlice' ? -1 : 0)!.id)
    } else if (action === 'nextSlice') turn(1)
    else if (action === 'previousSlice') turn(-1)
    else if (action === 'child') node.children.length && api.open(node.children[0].id)
    else if (action === 'parent') api.open(node.parent!.id)
    else if (action === 'addBeside' && !isRoot) addBeside(node)
    else if (action === 'addInside') addInside(node)
    else if (action === 'removeSlice' && !isRoot) remove(node)
    else if (action === 'checkSlice' && opened?.kind === 'task') api.toggle(node.id)
    else if (action === 'levelUp') go(-1)
    else if (action === 'levelDown') go(1)
    else return
    e.preventDefault()
  }

  // Closing the panel or a message can leave nothing focused. The keys still belong to the wheel.
  const lost = useEffectEvent((e: globalThis.KeyboardEvent) => {
    // Not a key that was pressed in a field, even if that field just let go because of it.
    if (e.defaultPrevented || e.target !== document.body || document.querySelector('dialog, [role="dialog"]')) return
    host.current!.focus({ preventScroll: true })
    key(e)
  })
  useEffect(() => {
    window.addEventListener('keydown', lost)
    return () => window.removeEventListener('keydown', lost)
  }, [])

  return (
    <div
      ref={host}
      className="radial"
      data-wheel
      data-quiet-focus
      tabIndex={0}
      role="tree"
      aria-label={root.title}
      onPointerDown={grab}
      onClick={pick}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget) key(e)
      }}
    >
      {size.h > 0 && (
        <svg className="wheel" width={size.w} height={size.h} viewBox={`${-size.w / 2} ${-size.h / 2} ${size.w} ${size.h}`}>
          <Disc wheel={wheel} radius={radius} settled={settled} selected={opened?.id} carried={carried} />
          <rect ref={line} className="between" width={3} rx={1.5} />
          <path ref={cap} className="cap" />
        </svg>
      )}
      {tree.children.length > 0 && <Overview label={tr('Show everything')} tree={tree} wheel={wheel} selected={opened?.id} />}
      {size.h > 0 && (
        <RadialTools
          size={size} radius={radius} settled={settled} current={current} isRoot={isRoot} top={top} lowest={lowest}
          addBeside={addBeside} addInside={addInside} remove={remove} go={go}
        />
      )}
      <Tip host={host} tree={tree} root={root} />
    </div>
  )
}
