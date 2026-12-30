import { memo, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { AlignLeft, ChevronDown, Plus, Trash2 } from 'lucide-react'
import type { Api } from './api'
import { shortRange } from './dates'
import { tr, type Language } from './language'
import type { Task } from './model'
import { nest } from './moving'
import { actionFor } from './shortcuts'
import { Check } from './ui'
import type { useBoardDrag } from './useBoardDrag'
import { taskMarker } from './useTaskSelection'

/** A row fades out looking the way it did under the pointer. */
export const stayLit = (e: MouseEvent) => e.currentTarget.closest('.row, .column')!.classList.add('lit')

export interface RowActions {
  api: Api
  drag: ReturnType<typeof useBoardDrag>
  go: (id: string, focus?: string) => void
  reveal: (id: string) => void
  addSubtask: (id: string) => void
}

interface Props {
  task: Task
  depth: number
  actions: RefObject<RowActions>
  today: string
  current: boolean
  marked: boolean
  leaving: boolean
  parent: boolean
  limit: boolean
  back?: string
  closed: boolean
  /** Another language draws it again. */
  language: Language
}

/** Rows only redraw when their own appearance changes. Event handlers read
 * the latest committed actions, including updated keyboard shortcuts.
 */
export const TaskRow = memo(function TaskRow({
  task: t, depth, actions, today, current, marked, leaving, parent, limit, back, closed,
}: Props) {
  const on = !!t.doneAt !== leaving
  const key = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || e.nativeEvent.isComposing || e.defaultPrevented) return
    const { api } = actions.current
    const action = actionFor(api.keys, e, 'Tasks')
    if (!action) return
    const rows = [...document.querySelectorAll<HTMLElement>('[data-row]')]
    const at = rows.indexOf(e.currentTarget)
    switch (action) {
      case 'next': rows[at + 1]?.focus(); break
      case 'previous': rows[at - 1]?.focus(); break
      case 'collapse':
        if (back) actions.current.go(back, t.id)
        else if (!limit) api.collapse(t.id, true)
        break
      case 'expand':
        if (limit && parent) actions.current.go(t.id)
        else api.collapse(t.id, false)
        break
      case 'open': api.open(t.id); break
      case 'toggle': api.toggle(t.id); break
      case 'remove': {
        const after = rows.slice(at + 1).find((r) => Number(r.dataset.depth) <= depth) ?? rows[at - 1]
        api.trash(t.id)
        after?.focus()
        break
      }
      case 'indent':
      case 'outdent':
        if (back && action === 'indent') return
        if (!nest(api, t, action === 'outdent')) return
        // Moving a row rebuilds it somewhere else. The keyboard stays on it.
        const next = document.querySelector<HTMLElement>(`[data-row="${t.id}"]`)
        if (next) next.focus()
        else actions.current.reveal(t.id)
        break
      default: return
    }
    e.preventDefault()
  }

  return (
    <div
      className={'row' + (current ? ' current' : '') + (on ? ' done' : '') + (leaving ? ' leaving' : '')}
      data-row={t.id}
      {...taskMarker(t.id, marked)}
      data-depth={depth}
      tabIndex={0}
      role="group"
      aria-label={t.title}
      onPointerDown={(e) => actions.current.drag(e, t)}
      onClick={() => actions.current.api.open(t.id)}
      onKeyDown={key}
    >
      {parent && !limit && (
        <button
          className="chev"
          aria-label={tr(closed ? 'Expand {title}' : 'Collapse {title}', { title: t.title })}
          aria-expanded={!closed}
          onClick={(e) => {
            e.stopPropagation()
            actions.current.api.collapse(t.id, !closed)
          }}
        >
          <ChevronDown size={14} />
        </button>
      )}
      <Check on={on} priority={t.priority} label={t.title} toggle={() => actions.current.api.toggle(t.id)} />
      <div className="body">
        <span className="title">{t.title}</span>
        {t.date && <span className="when">{shortRange(t, today)}</span>}
      </div>
      {t.body && <div className="extra"><AlignLeft size={13} aria-label={tr('Has notes')} /></div>}
      <div className="tools">
        <button
          className="icon small"
          title={tr('Add subtask')}
          aria-label={tr('Add subtask to {title}', { title: t.title })}
          onClick={(e) => {
            e.stopPropagation()
            actions.current.addSubtask(t.id)
          }}
        >
          <Plus size={15} />
        </button>
        <button
          className="icon small"
          title={tr('Delete')}
          aria-label={tr('Delete {title}', { title: t.title })}
          onClick={(e) => {
            e.stopPropagation()
            stayLit(e)
            actions.current.api.trash(t.id)
          }}
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  )
})
