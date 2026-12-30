import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import { dates } from './dateSpans'
import { groupKey } from './ganttLayout'
import { ROW } from './GanttTimeline'
import { tr } from './language'
import type { Task } from './model'
import { capture } from './motion'
import { isDated, nest } from './moving'
import { branch, patchTask } from './operations'
import { actionFor } from './shortcuts'
import { Adder, Check, OneMore, Rename, Share } from './ui'
import type { GanttChart } from './useGantt'
import type { Carry } from './useGanttDrag'

export function GanttRail({ chart, carry, listId }: { chart: GanttChart; carry: Carry; listId: string }) {
  const { api, host, draft, nearRows, index, focused, goal, held, lifted, strips, total,
    node, create, setAdding, startDay } = chart
  const { rail, reveal } = chart.timeline
  const [renaming, setRenaming] = useState<string | null>(null)
  const endAdding = (parent: Task, text: string, keys: boolean) => {
    const end = () => {
      capture()
      if (text) api.addTask(parent.sectionId, text, { parentId: parent.id })
      setAdding(null)
    }
    if (!keys) return end()
    // One at a time. The keys go on from the task.
    flushSync(end)
    node('name-' + parent.id)?.focus({ preventScroll: true })
  }
  const key = (e: KeyboardEvent<HTMLElement>, t: Task) => {
    if (e.target !== e.currentTarget || e.nativeEvent.isComposing || e.defaultPrevented) return
    const action = actionFor(api.keys, e, 'Tasks')
    if (!action) return
    const all = [...host.current!.querySelectorAll<HTMLElement>('.g-name[tabindex]')]
    const at = all.indexOf(e.currentTarget)
    if (action === 'next') all[at + 1]?.focus()
    else if (action === 'previous') all[at - 1]?.focus()
    else if (action === 'collapse') api.collapse(t.id, true)
    else if (action === 'expand') api.collapse(t.id, false)
    else if (action === 'open') api.open(t.id)
    else if (action === 'toggle') api.toggle(t.id)
    else if (action === 'indent' || action === 'outdent') {
      const day = startDay()
      const parent = t.parentId && api.taskById.get(t.parentId)
      const alone = action === 'outdent' && parent && !parent.parentId && !isDated(api.data, branch(api.data.tasks, t.id))
      if (!nest(api, t, action === 'outdent', {
        shown: (id) => index.has(id),
        also: alone ? (d) => patchTask(d, t.id, dates(day)) : undefined,
      })) return
      node('name-' + t.id)?.focus()
    }
    else if (action === 'remove') {
      const depth = (el: HTMLElement) => Number(el.style.getPropertyValue('--depth'))
      const after = all.slice(at + 1).find((el) => depth(el) <= depth(e.currentTarget)) ?? all[at - 1]
      api.trash(t.id)
      after?.focus()
    } else return
    e.preventDefault()
  }
  return (
    <div className="g-rail" ref={rail}>
      <div className="g-strip" ref={(el) => { strips.current[0] = el }} />
      {nearRows.map((r) => r.kind === 'add' ? (draft?.sectionId === r.section.id ? (
        <div key={draft.id} className="g-name" data-unsorted={api.groups.get(r.section.id)?.unsorted || undefined} data-flip={'name-' + draft.id} style={{ top: index.get(r.id)! * ROW }}>
          <Check on={false} label={tr('New task')} toggle={() => {}} />
          <span className={'title' + (draft.title ? '' : ' unnamed')}>{draft.title || tr('New task')}</span>
        </div>
      ) : (
        <div
          key={r.id}
          className="g-name add"
          data-flip={'name-' + r.id}
          style={{ top: index.get(r.id)! * ROW }}
          onFocus={() => { focused.current = r.id }}
        >
          <Adder
            icon={<Plus size={16} strokeWidth={1.8} />}
            placeholder={tr('Add task')}
            label={tr('Add task to {title}', { title: r.section.title })}
            add={(text) => create(r.section.id, text, startDay())}
          />
        </div>
      )) : r.kind === 'sub' ? (
        <OneMore
          key={r.id}
          className="g-name field"
          data-flip={'name-' + r.id}
          style={{ top: index.get(r.id)! * ROW, '--depth': r.depth } as CSSProperties}
          onFocus={() => { focused.current = r.id }}
          icon={<Plus size={16} strokeWidth={1.8} />}
          placeholder={tr('Add subtask')}
          label={tr('New subtask of {title}', { title: r.task.title })}
          end={(text, keys) => endAdding(r.task, text, keys)}
        />
      ) : r.kind === 'section' ? (
        <div
          key={r.id}
          className="g-name group"
          data-unsorted={api.groups.get(r.id)?.unsorted || undefined}
          data-flip={'name-' + r.id}
          data-lit={goal === r.id || undefined}
          style={{ top: index.get(r.id)! * ROW }}
          onFocus={() => { focused.current = r.id }}
        >
          <button
            className="chev"
            aria-label={tr(r.closed ? 'Expand {title}' : 'Collapse {title}', { title: r.section.title })}
            aria-expanded={!r.closed}
            onClick={() => api.collapse(groupKey(r.id), !r.closed)}
          >
            <ChevronDown size={14} />
          </button>
          {renaming === r.id ? (
            <Rename value={r.section.title} label={tr('Column name')} save={(name) => api.retitle(r.id, name)} close={() => setRenaming(null)} />
          ) : (
            <h2 title={tr('Double-click to rename')} onDoubleClick={() => setRenaming(r.id)}>{r.section.title}</h2>
          )}
          {/* The same number as in Kanban, and why there are fewer here. */}
          <span className="num">{r.scheduled < r.total ? tr('{n}\u00a0of\u00a0{total} scheduled', { n: r.scheduled, total: r.total }) : r.total}</span>
          <Share percent={api.groups.get(r.id)?.percent} />
          {!api.groups.get(r.id)?.unsorted && (
            <button className="icon small" title={tr('Delete column')} aria-label={tr('Delete column {title}', { title: r.section.title })} onClick={() => api.trash(r.id)}>
              <Trash2 size={14} />
            </button>
          )}
        </div>
      ) : (
        <div
          key={r.id}
          className={'g-name' + (api.selected === r.id ? ' current' : '') + (lifted(r.id) && held?.id !== r.id ? ' lifted' : '') + (api.leaving.has(r.id) ? ' done' : '')}
          data-unsorted={api.groups.get(r.task.sectionId)?.unsorted || undefined}
          data-flip={'name-' + r.id}
          {...api.selection.mark(r.id)}
          style={{ top: index.get(r.id)! * ROW, '--depth': r.depth } as CSSProperties}
          tabIndex={0}
          role="group"
          aria-label={r.task.title}
          onFocus={() => { focused.current = r.id }}
          onPointerDown={(e) => carry(e, r.task)}
          onClick={() => {
            api.open(r.id)
            reveal(r.id)
          }}
          onKeyDown={(e) => key(e, r.task)}
        >
          {r.parent && (
            <button
              className="chev"
              aria-label={tr(r.closed ? 'Expand {title}' : 'Collapse {title}', { title: r.task.title })}
              aria-expanded={!r.closed}
              onClick={(e) => {
                e.stopPropagation()
                api.collapse(r.id, !r.closed)
              }}
            >
              <ChevronDown size={14} />
            </button>
          )}
          <Check on={api.leaving.has(r.id)} priority={r.task.priority} label={r.task.title} toggle={() => api.toggle(r.id)} />
          <span className="title" title={r.task.title}>{r.task.title}</span>
          <div className="tools">
            <button
              className="icon small"
              title={tr('Add subtask')}
              aria-label={tr('Add subtask to {title}', { title: r.task.title })}
              onClick={(e) => {
                e.stopPropagation()
                api.collapse(r.id, false)
                capture()
                setAdding(r.id)
              }}
            >
              <Plus size={15} />
            </button>
            <button
              className="icon small"
              title={tr('Delete')}
              aria-label={tr('Delete {title}', { title: r.task.title })}
              onClick={(e) => {
                e.stopPropagation()
                api.trash(r.id)
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      ))}
      <div className="g-name group add" data-flip="g-end" style={{ top: total * ROW }}>
        <Adder
          id="column-adder"
          icon={<Plus size={15} strokeWidth={1.9} />}
          placeholder={tr('Add column')}
          add={(text) => api.addColumn(listId, text)}
        />
      </div>
    </div>
  )
}
