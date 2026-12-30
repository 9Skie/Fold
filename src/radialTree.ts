import { priorityWeight, type List, type Priority, type Section, type Task } from './model'
import { summarize, type Groups } from './progress'

/** One index shared by all zoom levels of an immutable wheel. A subtree occupies
 * [start, end) in preorder, so a lookup stays local even after zooming in.
 */
interface Index {
  byId: Map<string, Node>
  order: Node[]
}

export class Node {
  readonly children: Node[] = []
  readonly weight: number
  readonly progress: number
  readonly share: boolean
  parent: Node | null = null
  start = -1
  end = -1
  depth = 0
  height = 0
  childWeight = 0
  sibling = 0

  constructor(
    readonly index: Index,
    readonly id: string,
    readonly title: string,
    readonly kind: 'list' | 'column' | 'task',
    percent: number | null,
    readonly priority: Priority = 0,
    readonly unsorted = false,
  ) {
    index.byId.set(id, this)
    this.weight = priorityWeight(priority)
    this.progress = percent ?? 0
    this.share = kind !== 'task' && percent !== null
  }

  add(child: Node) {
    child.parent = this
    child.sibling = this.children.length
    this.childWeight += child.weight
    this.children.push(child)
  }
}

export function radialTree(list: List, sections: Section[], tasks: Task[], groups: Groups = summarize({ lists: [list], sections, tasks })): Node {
  const index: Index = { byId: new Map(), order: [] }
  const { byId, order } = index
  const root = new Node(index, list.id, list.title, 'list', groups.get(list.id)?.percent ?? null)
  for (const s of sections) {
    if (s.listId !== list.id || s.deletedAt) continue
    const group = groups.get(s.id)
    root.add(new Node(index, s.id, s.title, 'column', group?.percent ?? null, 0, group?.unsorted))
  }
  // Library order is sibling order. A child can precede its parent.
  const shown = tasks.filter((t) => !t.deletedAt && !t.doneAt && byId.get(t.sectionId)?.kind === 'column')
  for (const t of shown) new Node(index, t.id, t.title, 'task', t.progress, t.priority, byId.get(t.sectionId)!.unsorted)
  for (const t of shown) byId.get(t.parentId ?? t.sectionId)?.add(byId.get(t.id)!)

  const stack = [root]
  while (stack.length) {
    const node = stack.pop()!
    node.start = order.length
    node.end = order.push(node)
    node.depth = node.parent ? node.parent.depth + 1 : 0
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i])
  }
  for (let i = order.length - 1; i > 0; i--) {
    const node = order[i]
    const parent = node.parent!
    parent.end = Math.max(parent.end, node.end)
    parent.height = Math.max(parent.height, node.height + 1)
  }
  return root
}

export function findNode(root: Node, id: string | null) {
  const node = id && root.index.byId.get(id)
  return node && node.start >= root.start && node.start < root.end ? node : null
}

export function pathTo(node: Node) {
  const path: Node[] = []
  for (let at: Node | null = node; at; at = at.parent) path.push(at)
  return path.reverse()
}
