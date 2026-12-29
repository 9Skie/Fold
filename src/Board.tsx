import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { List as ListIcon, Plus, Trash2 } from 'lucide-react'
import { useApi } from './api'
import { edgeSpeed, press } from './drag'
import { INBOX, type Section, type Task } from './model'
import { keepInView } from './motion'
import { pickUp, sendOff } from './moving'
import { placeBefore } from './operations'
import { stayLit } from './TaskRow'
import { RowMenu, TaskCard, useTree } from './TaskRows'
import { Adder, Popover, Rename, type Anchor } from './ui'
import { taskId } from './useTaskSelection'
import './board.css'

const plus = <Plus size={16} strokeWidth={1.8} />
/** How far along a column or a whole list is: the same number as in Radial. */
export function Share({ id }: { id: string }) {
  const group = useApi().groups.get(id)
  if (!group?.roots) return null
  return <span className="share" title={group.done ? `Includes ${group.done} completed` : undefined}>{group.percent}%</span>
}

function AddTask({ section, label, id, tree }: {
  section: Section; label: string; id?: string; tree: ReturnType<typeof useTree>
}) {
  const api = useApi()
  return (
    <Adder
      id={id}
      icon={plus}
      placeholder="Add task"
      label={label}
      add={(text) => { tree.added.current = api.addTask(section.id, text, { first: true }) }}
    />
  )
}

/** Inbox has one destination per list. Picking one never opens a second menu. */
function InboxMenu({ id, anchor, close }: { id: string; anchor: Anchor; close: () => void }) {
  const api = useApi()
  const { selection } = api
  const lists = api.data.lists.filter((l) => l.id !== INBOX && !l.deletedAt)
  const several = selection.includes(id) && selection.ids.size + ' tasks'
  const heading = several ? `Move ${several} to` : 'Move to list'
  return (
    <Popover anchor={anchor} close={close} className="menu inbox-menu" label={heading}>
      <h3>{heading}</h3>
      {!lists.length && <p>Create a list in the sidebar first.</p>}
      {lists.map((l) => (
        <button className="menu-item" key={l.id} title={l.title} onClick={() => {
          close()
          const row = document.querySelector(`.view:not([inert]) [data-row="${id}"]`)!
          sendOff(row, several || api.taskById.get(id)!.title, l.id, () => selection.send(id, l.id))
        }}>
          <ListIcon size={15} />
          <span>{l.title}</span>
        </button>
      ))}
    </Popover>
  )
}

/** Inbox: the same rows as a board, in one wide column. */
export function SimpleList({ section, tasks }: { section: Section; tasks: Task[] }) {
  const tree = useTree(tasks)
  const roots = tree.children.get(section.id) ?? []
  const [menu, setMenu] = useState<{ anchor: Anchor; id: string } | null>(null)
  return (
    <div className="page" onContextMenu={(e) => {
      const id = taskId(e.target)
      if (!id) return
      e.preventDefault()
      setMenu({ id, anchor: { x: e.clientX, y: e.clientY } })
    }}>
      <div className="page-inner" data-section={section.id}>
        <AddTask tree={tree} section={section} label="Add task to Inbox" id="first-adder" />
        <div className="cards">
          {roots.map((t) => <TaskCard key={t.id} root={t} tree={tree} />)}
        </div>
        {!roots.length && <div className="empty" data-flip="empty">Nothing in your inbox</div>}
      </div>
      {menu && tasks.some((t) => t.id === menu.id && !t.doneAt) && (
        <InboxMenu {...menu} close={() => setMenu(null)} />
      )}
    </div>
  )
}

export function Board({ listId, sections, tasks, reveal }: { listId: string; sections: Section[]; tasks: Task[]; reveal?: string }) {
  const api = useApi()
  const tree = useTree(tasks, true, reveal)
  const [menu, setMenu] = useState<{ anchor: Anchor; id: string } | null>(null)
  const menuTask = menu && api.taskById.get(menu.id)
  const [renaming, setRenaming] = useState<string | null>(null)
  const board = useRef<HTMLDivElement>(null)

  // Changing the order takes columns out and puts them back, which would scroll their lists to the top.
  const scrolled = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    for (const el of board.current!.querySelectorAll<HTMLElement>('.column')) {
      el.querySelector('.cards')!.scrollTop ||= scrolled.current.get(el.dataset.section!) ?? 0
    }
  }, [sections])

  useLayoutEffect(() => keepInView(board.current!, () => board.current?.querySelector('.row.current')?.closest('.column')), [])

  const dragColumn = (e: PointerEvent<HTMLElement>, section: Section) => {
    if ((e.target as Element).closest('button, input')) return
    const el = e.currentTarget.closest<HTMLElement>('.column')!
    let held: ReturnType<typeof pickUp>
    let line: HTMLElement
    let before: string | undefined
    let scrolled = 0
    const aim = (p: { x: number }) => {
      const columns = [...board.current!.querySelectorAll<HTMLElement>('[data-section]')]
      const boxes = columns.map((c) => c.getBoundingClientRect())
      const i = boxes.findIndex((b) => p.x < b.left + b.width / 2)
      before = i < 0 ? undefined : columns[i].dataset.section
      const x = i < 0 ? boxes.at(-1)!.right + 7 : boxes[i].left - 7
      Object.assign(line.style, { left: x - 1 + 'px', top: boxes[0].top + 14 + 'px', height: '180px', opacity: '1' })
    }
    press(e, {
      begin: () => {
        held = pickUp(e, el)
        line = document.body.appendChild(document.createElement('div'))
        line.className = 'drop-line upright'
      },
      move: (p) => {
        held.place(p)
        aim(p)
      },
      tick: (p) => {
        const b = board.current!.getBoundingClientRect()
        board.current!.scrollLeft += edgeSpeed(p.x, b.left, b.right)
        if (board.current!.scrollLeft !== scrolled) aim(p)
        scrolled = board.current!.scrollLeft
      },
      end: (_, commit) => {
        line.remove()
        const next = sections[sections.indexOf(section) + 1]?.id
        if (!commit || before === section.id || before === next) return held.land()
        held.land(() => api.edit((d) => placeBefore(d.sections, section.id, before)))
      },
    })
  }

  return (
    <div
      className="board"
      ref={board}
      onContextMenu={(e) => {
        const id = taskId(e.target)
        if (!id) return
        e.preventDefault()
        setMenu({ id, anchor: { x: e.clientX, y: e.clientY } })
      }}
      onClick={(e) => {
        if (!(e.target as Element).closest('.row, .column-head, .adder, .sub-adder')) api.open(null)
      }}
    >
      {sections.map((s, i) => {
        const roots = tree.children.get(s.id) ?? []
        const count = api.groups.get(s.id)?.open ?? 0
        const permanent = api.place(s.id).list.defaultSectionId === s.id
        return (
          <section key={s.id} className="column" data-section={s.id} data-flip={s.id} aria-label={s.title}>
            <div className="column-head" onPointerDown={(e) => dragColumn(e, s)}>
              {renaming === s.id ? (
                <Rename value={s.title} label="Column name" save={(name) => api.retitle(s.id, name)} close={() => setRenaming(null)} />
              ) : (
                <h2 title={permanent ? 'Tasks moved to this list arrive here. Double-click to rename.' : 'Double-click to rename'} onDoubleClick={() => setRenaming(s.id)}>{s.title}</h2>
              )}
              <span className="num">{count}</span>
              <Share id={s.id} />
              {!permanent && <button
                className="icon small"
                title="Delete column"
                aria-label={'Delete column ' + s.title}
                onClick={(e) => {
                  stayLit(e)
                  api.trash(s.id)
                }}
              >
                <Trash2 size={14} />
              </button>}
            </div>
            <AddTask tree={tree} section={s} label={'Add task to ' + s.title} id={i === 0 ? 'first-adder' : undefined} />
            <div className="cards" onScroll={(e) => scrolled.current.set(s.id, e.currentTarget.scrollTop)}>
              {roots.map((t) => <TaskCard key={t.id} root={t} tree={tree} />)}
            </div>
          </section>
        )
      })}
      <div className="add-column" data-flip="column-adder">
        <Adder
          icon={plus}
          placeholder="Add column"
          className="column-adder"
          id="column-adder"
          add={(text) => { tree.added.current = api.addColumn(listId, text) }}
        />
      </div>
      {menu && menuTask && !menuTask.deletedAt && !menuTask.doneAt && (
        <RowMenu
          anchor={menu.anchor}
          task={menuTask}
          close={() => setMenu(null)}
          addSubtask={() => tree.actions.current.addSubtask(menu.id)}
        />
      )}
    </div>
  )
}
