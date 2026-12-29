import { edgeSpeed, type Point } from './drag'
import { clamp } from './dateSpans'
import type { Task } from './model'
import { listUnder, spotAmong, type Spot } from './moving'

/** A sidebar drop goes to Unsorted. On the board, aim within the open column. */
export function boardSpot(root: HTMLElement, p: Point, moving: ReadonlySet<string>, tasks: ReadonlyMap<string, Task>): Spot | null {
  const side = listUnder(p)
  if (side) return side
  const bounds = root.getBoundingClientRect()
  if (p.x < bounds.left || p.x > bounds.right || p.y < bounds.top || p.y > bounds.bottom) return null
  let column: HTMLElement | undefined
  let nearest = Infinity
  for (const el of root.querySelectorAll<HTMLElement>('[data-section]')) {
    const b = el.getBoundingClientRect()
    const away = Math.max(b.left - p.x, 0, p.x - b.right)
    if (away < nearest) [nearest, column] = [away, el]
  }
  if (!column || nearest > 140) return null
  const list = column.querySelector('.cards')!
  const cards = list.getBoundingClientRect()
  const all = [...column.querySelectorAll<HTMLElement>('[data-row]')].filter((el) => !moving.has(el.dataset.row!))
  const rows = all.map((el) => {
    // Reorder around the original card, nest inside the task the user can see.
    const node = el.parentElement!
    const id = node.dataset.card ?? el.dataset.row!
    const box = el.getBoundingClientRect()
    const top = id === el.dataset.row ? box.top : node.getBoundingClientRect().top
    const bottom = el.nextElementSibling?.matches('.card-deeper') ? node.getBoundingClientRect().bottom : box.bottom
    return { el, id, intoId: el.dataset.row, depth: Number(el.dataset.depth), top, bottom }
  })
  // Only the card under the pointer can shift a nested drop. A line between
  // top-level cards always spans the column, even if the first card scrolled.
  const { left, right } = column.getBoundingClientRect()
  const over = rows.find((r) => p.y < r.bottom)
  const card = over?.el.closest('[data-card]')
  const start = left - (card?.scrollLeft ?? 0)
  const spot = spotAmong(rows, p, tasks, {
    sectionId: column.dataset.section!,
    from: (depth) => depth ? clamp(start + depth * 25, left, right) : left,
    to: (depth) => {
      if (!depth) return right
      const row = card?.querySelector(`[data-depth="${depth}"]`)
      return clamp(row?.getBoundingClientRect().right ?? right, left, right)
    },
    top: cards.top + 2,
    bottom: !over ? rows.at(-1)?.el.closest('[data-card]')?.getBoundingClientRect().bottom : undefined,
    gap: parseFloat(getComputedStyle(list).rowGap),
  })
  // Don't silently drop into a row that has scrolled completely out of sight.
  if (spot.kind === 'between' && spot.line && spot.line.width <= 0) return null
  if (spot.kind === 'into' && card && card.scrollWidth > card.clientWidth) {
    const box = spot.el.getBoundingClientRect()
    if (box.left >= right || box.right <= left) return null
  }
  return spot
}

export function scrollBoard(root: HTMLElement, p: Point) {
  const hit = document.elementFromPoint(p.x, p.y)
  const card = hit?.closest('.page [data-card]:not(.lifted)')
  const offset = card?.scrollLeft
  if (card && root.contains(card) && card.scrollWidth > card.clientWidth) {
    const b = card.getBoundingClientRect()
    card.scrollLeft += edgeSpeed(p.x, b.left, b.right, 24)
  }
  const shifted = card?.scrollLeft !== offset
  const board = root.querySelector<HTMLElement>('.board')
  const x = board?.scrollLeft
  if (board && !shifted) {
    const b = board.getBoundingClientRect()
    if (p.x >= b.left && p.x <= b.right) board.scrollLeft += edgeSpeed(p.x, b.left, b.right)
  }
  const cards = hit?.closest('[data-section]')?.querySelector('.cards')
  const view = cards?.closest('.page') ?? cards
  const y = view?.scrollTop
  if (view && root.contains(view)) {
    const b = view.getBoundingClientRect()
    view.scrollTop += edgeSpeed(p.y, b.top, Math.min(b.bottom, innerHeight), 36)
  }
  return shifted || board?.scrollLeft !== x || view?.scrollTop !== y
}
