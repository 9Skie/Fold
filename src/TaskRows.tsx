import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { ChevronRight, Copy, Flag, ListPlus, Plus, Trash2 } from 'lucide-react'
import { useApi } from './api'
import { CardPath } from './CardPath'
import { LAST_LEVEL, previousPage, useCardNavigation } from './cardNavigation'
import { tr } from './language'
import type { Priority, Task } from './model'
import { EASE, calm, capture, play } from './motion'
import { fly, settle } from './moving'
import { byParent } from './operations'
import { TaskRow, type RowActions } from './TaskRow'
import { OneMore, Popover, type Anchor } from './ui'
import { useBoardDrag } from './useBoardDrag'

const priorities = ['None', 'Low', 'Medium', 'High'] as const
const plus = <Plus size={16} strokeWidth={1.8} />
interface Tree {
  cards: ReturnType<typeof useCardNavigation>
  actions: React.RefObject<RowActions>
  added: React.RefObject<string>
  /** Cards on a board show how far along they are. */
  fills: boolean
  children: Map<string, Task[]>
  adding: string | null
  setAdding: (id: string | null) => void
}

export function TaskCard({ root, tree }: { root: Task; tree: Tree }) {
  const { taskById } = useApi()
  const path = tree.cards.paths.get(root.id)
  const head = path ? taskById.get(path.at(-1)!)! : root
  return <TaskNode key={head.id} task={head} depth={0} tree={tree} path={path} />
}

function TaskNode({ task: t, depth, tree, path }: { task: Task; depth: number; tree: Tree; path?: string[] }) {
  const api = useApi()
  const kids = tree.children.get(t.id) ?? []
  const limit = tree.fills && depth === LAST_LEVEL
  const closed = api.collapsed.has(t.id)
  const adding = tree.adding === t.id
  const on = !!t.doneAt !== api.leaving.has(t.id)

  return (
    <div
      className={'node' + (depth ? ' nested' : '') + (tree.fills ? ' fills' : '')}
      data-flip={t.id}
      data-card={depth ? undefined : path?.[0] ?? t.id}
      style={{ '--depth': depth, '--at': (on ? 100 : t.progress) + '%' } as CSSProperties}
    >
      {path && <CardPath path={path} go={tree.cards.go} />}
      <TaskRow
        task={t}
        depth={depth}
        actions={tree.actions}
        today={api.today}
        current={api.selected === t.id}
        marked={api.selection.ids.has(t.id)}
        leaving={api.leaving.has(t.id)}
        parent={kids.length > 0}
        limit={limit}
        back={path && previousPage(path)}
        closed={closed}
        language={api.language}
      />
      {limit ? kids.length > 0 && (
        <button className="card-deeper" title={tr('Open subtasks of {title}', { title: t.title })}
          onClick={(e) => { e.stopPropagation(); tree.cards.go(t.id) }}>
          {tr(kids.length === 1 ? '1 subtask' : '{n} subtasks', { n: kids.length })} <ChevronRight size={14} />
        </button>
      ) : !closed && kids.map((k) => <TaskNode key={k.id} task={k} depth={depth + 1} tree={tree} />)}
      {adding && !limit && (
        <OneMore
          className="sub-adder"
          data-flip={'under ' + t.id}
          style={{ '--depth': depth + 1 } as CSSProperties}
          icon={plus}
          placeholder={tr('Add subtask')}
          label={tr('New subtask of {title}', { title: t.title })}
          end={(text, keys) => {
            const end = () => {
              const id = text && api.addTask(t.sectionId, text, { parentId: t.id })
              if (keys) tree.added.current = id
              tree.setAdding(null)
            }
            if (!keys) return end()
            // One at a time. The plus is there for the next one, and the keys go on from the card.
            flushSync(end)
            document.querySelector<HTMLElement>(`[data-row="${t.id}"]`)?.focus({ preventScroll: true })
          }}
        />
      )}
    </div>
  )
}

/** Kanban's context menu. The Inbox shares its rows but has its own navigation. */
export function RowMenu({ anchor, task, close, addSubtask }: {
  anchor: Anchor
  task: Task
  close: () => void
  addSubtask: () => void
}) {
  const api = useApi()
  const selected = api.selection.includes(task.id)
  const run = (action: () => void) => () => {
    close()
    action()
  }
  return (
    <Popover anchor={anchor} close={close} className="menu" label={tr('Actions for {title}', { title: task.title })}>
      {selected && <div className="places-list">{tr('{n} selected', { n: api.selection.ids.size })}</div>}
      {([3, 2, 1, 0] as Priority[]).map((p) => (
        <button key={p} className="menu-item" onClick={run(() => selected ? api.selection.priority(p) : api.update(task.id, { priority: p }))}>
          <Flag size={14} style={{ color: p ? `var(--p${p})` : undefined }} fill={p ? 'currentColor' : 'none'} />
          {tr(p ? priorities[p] : 'No priority')}
          {!selected && task.priority === p && <span className="end">✓</span>}
        </button>
      ))}
      <div className="menu-rule" />
      <button className="menu-item" onClick={run(addSubtask)}><ListPlus size={14} />{tr('Add subtask')}</button>
      <button className="menu-item" disabled={api.selection.copying} onClick={run(() => void api.selection.duplicate(selected ? undefined : task.id))}><Copy size={14} />{tr('Duplicate')}</button>
      <button className="menu-item" onClick={run(() => api.trash(task.id))}><Trash2 size={14} />{tr('Delete')}</button>
    </Popover>
  )
}

export function useTree(tasks: Task[], fills = false, reveal?: string) {
  const api = useApi()
  const cards = useCardNavigation(api, fills, reveal)
  const [adding, setAdding] = useState<string | null>(null)
  const children = useMemo(() => byParent(tasks.filter((t) => !t.doneAt)), [tasks])
  const added = useRef('')
  const handlers: RowActions = {
    api,
    drag: useBoardDrag(cards),
    go: cards.go,
    reveal: cards.reveal,
    addSubtask(id) {
      if (cards.atLimit(id)) cards.go(id, null)
      else {
        api.collapse(id, false)
        capture()
      }
      setAdding(id)
    },
  }
  const actions = useRef(handlers)
  useLayoutEffect(() => { actions.current = handlers })
  const tree: Tree = {
    cards,
    added,
    actions,
    fills,
    children,
    adding,
    setAdding(id) {
      capture()
      setAdding(id)
    },
  }
  useLayoutEffect(() => () => settle(), [tasks, adding, api.collapsed, cards.paths])
  // A row that went to another column or task was rebuilt there. The old one is the copy that flies over.
  const rows = useRef(new Map<string, { el: HTMLElement; width: number }>())
  useLayoutEffect(() => {
    const now = new Map([...document.querySelectorAll<HTMLElement>('.view:not([inert]) .node[data-flip]')].map((el) => [el.dataset.flip!, { el, width: el.offsetWidth }]))
    const moved = [...now].flatMap(([id, { el }]) => {
      const was = rows.current.get(id)
      return was && was.el !== el ? [{ was: was.el, width: was.width, el }] : []
    })
    rows.current = now
    // Once play() has put it back where it came from.
    if (moved.length && !calm()) queueMicrotask(() => {
      const landing = new Set<Element>(moved.map((m) => m.el))
      for (const { was, width, el } of moved) {
        const inside = el.parentElement!.closest('.node')
        if (!el.isConnected || el.matches('.landing') || (inside && landing.has(inside)) || !el.getAnimations().some((a) => a.id === 'flip')) continue
        const { left, top } = el.getBoundingClientRect()
        if (top < el.closest('.cards')!.getBoundingClientRect().top - 20) continue
        for (const n of [was, ...was.querySelectorAll('[data-flip], [data-row]')]) {
          n.removeAttribute('data-flip')
          n.removeAttribute('data-row')
        }
        was.inert = true
        was.classList.add('ghost', 'down')
        // The keyboard's ring goes along.
        was.querySelector('.row')!.classList.toggle('lit', el.querySelector('.row')!.matches('.by-keyboard :focus'))
        Object.assign(was.style, { left: '0', top: '0', width: width + 'px', translate: `${left}px ${top}px` })
        document.body.append(was)
        el.classList.add('landing')
        fly(was, el)
      }
    })
  }, [tasks, api.collapsed, cards.paths])
  // Scrolling before play() makes the scroll and the change one movement. What is new comes along.
  useLayoutEffect(() => {
    if (!added.current) return
    const el = document.querySelector(`[data-flip="${added.current}"]`)
    added.current = ''
    if (!el) return
    const { left, top } = el.getBoundingClientRect()
    // After a new column, the field for the next one stays in sight too.
    ;(el.matches('.column') ? el.nextElementSibling! : el).scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const now = el.getBoundingClientRect()
    const x = left - now.left
    const y = top - now.top
    // A subtask is inside its card, and that already slides.
    if ((x || y) && !el.matches('.nested') && !calm()) el.animate([{ transform: `translate(${x}px,${y}px)` }, {}], { duration: 240, easing: EASE })
  }, [tasks])
  useLayoutEffect(play, [adding])
  return tree
}
