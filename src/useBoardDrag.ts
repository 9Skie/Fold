import type { PointerEvent } from 'react'
import { useApi } from './api'
import type { useCardNavigation } from './cardNavigation'
import { boardSpot, scrollBoard } from './boardDrop'
import { press, type Point } from './drag'
import { someTasks } from './language'
import { INBOX, type Task } from './model'
import { draggedIds, marker, pickUp, pickUpName, useDrop, type Spot } from './moving'
/* Dragging a task: drop between two tasks to reorder, or onto one to nest it. */

export function useBoardDrag(cards: ReturnType<typeof useCardNavigation>) {
  const api = useApi()
  const drop = useDrop()
  return (e: PointerEvent<HTMLElement>, task: Task) => {
    if ((e.target as Element).closest('button, input')) return
    const node = e.currentTarget.closest<HTMLElement>('.node')!
    let moving: ReadonlySet<string>
    let held: ReturnType<typeof pickUp>
    let mark: ReturnType<typeof marker>
    let spot: Spot | null = null
    const root = node.closest<HTMLElement>('.view')!
    const aim = (p: Point) => mark.show((spot = boardSpot(root, p, moving, api.taskById)))
    press(e, {
      begin: () => {
        moving = draggedIds(api, task)
        const group = api.selection.includes(task.id)
        if (task.sectionId === INBOX) {
          held = pickUpName(node, group ? someTasks(api.selection.ids.size) : task.title)
        } else {
          held = pickUp(e, node)
          if (group) held.ghost.dataset.count = String(api.selection.ids.size)
        }
        mark = marker()
      },
      move: (p) => {
        held.place(p)
        aim(p)
      },
      tick: (p) => { if (scrollBoard(root, p)) aim(p) },
      end: (_, commit) => {
        mark.remove()
        const parent = commit && spot?.kind === 'into' && spot.parentId
        const hides = parent && cards.atLimit(parent)
        drop(task, commit ? spot : null, (change) => held.land(change && (() => {
          change()
          // Dropped at level five it would disappear from view. The card opens there in the same go, and it lands inside.
          if (hides && api.live.task(task.id)?.parentId === parent) cards.go(parent, task.id)
        })))
      },
    })
  }
}
