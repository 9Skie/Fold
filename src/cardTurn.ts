import { after, claim, picture, type Pace } from './motion'

/** Slower than a row that makes room: it goes further, and your eyes follow the task you opened. */
export const TURN: Pace = { duration: 400, easing: 'cubic-bezier(.3,0,.1,1)' }

const box = (el: Element) => el.getBoundingClientRect()
const round = (el: Element) => getComputedStyle(el).borderRadius
const px = (...sizes: number[]) => sizes.map((n) => n + 'px').join(' ')
const rowsIn = (el: Element) => new Map([...el.querySelectorAll('[data-row]')].map((r) => [r.getAttribute('data-row')!, r]))
/** Two rows of one task line up by their checkboxes. */
const way = (from: Element, to: Element) => {
  const [a, b] = [from, to].map((row) => box(row.querySelector('.check')!))
  return { x: b.left - a.left, y: b.top - a.top }
}

/** What comes starts there and ends in its own place. What goes does the opposite, and is only a picture by now. */
const move = (el: Element, comes: boolean, there: Keyframe, own: Keyframe = { translate: '0 0' }) =>
  el.animate(comes ? [there, own] : [own, there], { ...TURN, id: 'flip', fill: comes ? 'none' : 'forwards' })
const appear = (el: Element, delay: number) =>
  el.animate([{ opacity: 0 }, {}], { id: 'flip', duration: 190, delay, easing: 'ease-out', fill: 'backwards' })
const vanish = (el: Element, duration: number) =>
  el.animate([{}, { opacity: 0 }], { id: 'flip', duration, fill: 'forwards' })

/**
 * Another branch opens in a card. The task you open rises to the top and spreads out, what is in it unfolds
 * below, and everything around it makes way past the edges. Back is the same thing the other way around.
 * `from` and `to` are the ways down to the task on top, before and now. Everything is measured here,
 * and starts to move with what comes back.
 */
export function turn(card: HTMLElement, from: string[], to: string[]) {
  const was = claim(from.at(-1)!, card)
  if (!was) return
  // A fast return can interrupt a turn. Never measure an earlier picture as live rows.
  was.el.querySelector(':scope > .card-back')?.remove()
  const now = box(card)
  const [old, rows] = [was.el, card].map(rowsIn)
  const both = [...old.keys()].filter((id) => rows.has(id)).map((id) => [old.get(id)!, rows.get(id)!])
  const paired = new Set(both.flat())
  const [going, coming] = [was.el, card].map((view) =>
    [...view.querySelectorAll('.row, .card-deeper, .sub-adder')].filter((el) => !paired.has(el)))
  const [path0, path1] = [was.el, card].map((view) => view.querySelector<HTMLElement>(':scope > .card-path'))

  // What it looked like lies behind it, on a background as tall as it was.
  const back = document.createElement('div')
  back.className = 'card-back'
  Object.assign(back.style, { top: px(was.top - now.top), height: px(was.height) })
  back.append(picture(was.el))
  card.prepend(back)

  // One of the two is the branch, the other is the tree it belongs to.
  const deeper = to.length > from.length
  const [path, branch, tree] = deeper ? [to, rows, old] : [from, old, rows]
  const near = path.findLast((id) => tree.has(id))
  const place = tree.get(near!)
  const node = place?.parentElement
  const at = place ? way(branch.get(path.at(-1)!)!, place) : { x: 0, y: 0 }
  // It can be gone from there, or even further in. Then it belongs right under the last one above it.
  if (place && near !== path.at(-1)) {
    at.x += 25
    at.y += box(place).height + 6
  }
  const bottom = deeper ? now.bottom : was.top + was.height
  const below = node ? box(node).bottom - bottom + 6 : 0

  const glides = both.map(([a, b]) => glide(a, b))
  const unfolds = (deeper ? coming : going).map((el) => indent(el, deeper, at))
  const makeWay = (deeper ? going : coming).map((el) => {
    const above = !!node && !!(el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
    return { el, above, y: above || node?.contains(el) ? -at.y : -below }
  })

  return () => {
    for (const go of glides) go()
    unfolds.forEach((go, i) => {
      const el = go()
      if (deeper) appear(el, 50 + 16 * Math.min(i, 8))
      else vanish(el, 120)
    })
    for (const { el, above, y } of makeWay) {
      move(el, !deeper, { translate: px(0, y) })
      // Nothing takes the place of what is above. It can leave slowly, and be there early.
      if (deeper) vanish(el, above ? 220 : 90)
      else appear(el, above ? 50 : 110)
    }
    if (path0 && path1) {
      path0.style.visibility = 'hidden'
      for (const [i, el] of [...path1.children].entries()) if (el.textContent !== path0.children[i]?.textContent) appear(el, 0)
    } else if (path0) vanish(path0, 100)
    else if (path1) appear(path1, 180)
    const clip = card.animate([
      { clipPath: `inset(${px(was.top - now.top, 0, now.bottom - was.top - was.height)} round 10px)` },
      { clipPath: 'inset(0 0 0 round 10px)' },
    ], TURN)
    after(clip, () => back.remove())
  }
}

interface Start { x: number; y: number; cut?: number[]; end?: number; corners?: string }

/** Further in, a box starts more to the right and still ends where the others do, with its percentage. */
function indent(el: Element, comes: boolean, { x, y, cut = [0, x, 0], end = -x, corners = round(el) }: Start, there: Keyframe = {}, own: Keyframe = {}) {
  const [name, last] = ['.body', ':is(.extra, svg:last-child)'].map((part) => el.querySelector(':scope > ' + part))
  const usual = round(el)
  return () => {
    move(el, comes,
      { translate: px(x, y), clipPath: `inset(${px(...cut, 0)} round ${corners})`, ...there },
      { translate: '0 0', clipPath: `inset(${px(0, 0, 0, 0)} round ${usual})`, ...own })
    if (last) move(last, comes, { translate: px(end, 0) })
    // The percentage stays at the edge, and the name never runs into it.
    if (last && name) move(name, comes, { clipPath: `inset(${px(0, -end, 0, 0)})` }, { clipPath: `inset(${px(0, 0, 0, 0)})` })
    return el
  }
}

/** How a name is broken into lines. */
const lines = (title: Element) => [...title.getClientRects()].map((r) => Math.round(r.width)).join()

/** A task in both views goes from one place to the other. The wider of its two rows does, cut to the size of its box. */
function glide(a: Element, b: Element) {
  const comes = box(b).width >= box(a).width
  const [wide, thin] = comes ? [b, a] : [a, b]
  const [w, t] = [box(wide), box(thin)]
  const { x, y } = way(wide, thin)
  const [e, f] = [wide, thin].map((row) => row.querySelector('.extra'))
  // The task on top has no box of its own.
  const [wideBox, thinBox] = [wide, thin].map((row) => row.parentElement!.matches('.nested'))
  const shade = thinBox && !wideBox ? 'var(--field)' : 'transparent'
  const end = e && f ? box(f).left - box(e).left - x : 0
  const go = indent(wide, comes, {
    x, y, end, corners: round(thin),
    cut: [t.top - w.top - y, w.right + x - t.right, w.bottom + y - t.bottom],
  },
  { backgroundSize: `calc(var(--at) * ${t.width / w.width}) 100%, 100% 100%`, boxShadow: `inset 0 0 0 60px ${shade}` },
  { backgroundSize: 'var(--at) 100%, 100% 100%', boxShadow: 'inset 0 0 0 60px transparent' })
  const chev = !thin.querySelector('.chev') && wide.querySelector('.chev')
  const [before, after] = [a, b].map((row) => row.querySelector('.title')!)
  const same = lines(before) === lines(after)
  const color = getComputedStyle(thin).backgroundColor
  const wider = (by: number) => ['var(--field)', color].map((c) => `${by}px 0 ${c}`).join()
  return () => {
    go()
    if (chev) move(chev, comes, { opacity: 0 }, { opacity: 1 })
    // The keyboard's ring waits until it has almost arrived, and so does the other row.
    b.animate([{ outlineColor: 'transparent' }, {}], { id: 'flip', duration: 140, delay: 300, fill: 'backwards' })
    if (same) return void move(thin, !comes, { opacity: 0 }, { opacity: 0 })
    // Unless its name takes other lines there. Then the old words leave before the new ones come.
    move(thin, !comes, { translate: px(-x, -y), boxShadow: wider(x) }, { translate: '0 0', boxShadow: wider(0) })
    if (f) move(f, !comes, { translate: px(-end, 0) })
    vanish(a, 160)
    vanish(before, 90)
    appear(b, 0)
    appear(after, 80)
  }
}
