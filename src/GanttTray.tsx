import { useLayoutEffect, useMemo, useRef, type CSSProperties, type PointerEvent } from 'react'
import { ChevronDown, PanelBottom } from 'lucide-react'
import { defaults, type Prefs } from './api'
import { press } from './drag'
import { clamp } from './dateSpans'
import { tr } from './language'
import { Check } from './ui'
import type { GanttChart, GanttOptions } from './useGantt'
import type { Carry } from './useGanttDrag'
/** The header of the unscheduled tasks, which is all there is of them when they're hidden, and the least they need to be shown. */
const STRIP = 44
const LEAST = 114
/** Never so tall that no room is left for the days. */
const trayHeight = ({ unscheduled, tray }: Pick<Prefs, 'unscheduled' | 'tray'>) =>
  unscheduled ? `min(${Math.max(LEAST, tray)}px, max(${STRIP}px, 100% - 200px))` : STRIP + 'px'

export function GanttTray({ chart, carry, prefs, pref }: Pick<GanttOptions, 'prefs' | 'pref'> & {
  chart: GanttChart
  carry: Carry
}) {
  const { api, host, trayBox, loose, held } = chart
  const looseCount = loose.reduce((n, g) => n + g.count, 0)
  const changeTray = (patch: Partial<Prefs>) => {
    if (patch.unscheduled === false) api.selection.clear()
    pref(patch)
  }
  const latest = useRef(carry)
  useLayoutEffect(() => { latest.current = carry })
  /** Pulled down until no task fits, it's hidden. A small pull up brings it back as it was. */
  const resizeTray = (e: PointerEvent) => {
    const el = trayBox.current!
    const from = el.offsetHeight
    const most = Math.max(STRIP, host.current!.clientHeight - 200)
    let height = from
    press(e, {
      threshold: 1,
      mode: 'is-resizing-y',
      move: (p) => {
        height = clamp(from - p.dy, STRIP, most)
        el.style.height = height + 'px'
      },
      end: (p, commit) => {
        const fits = height >= Math.min(LEAST, most)
        const next = commit ? { unscheduled: fits || p.dy < 0, tray: fits ? height : prefs.tray } : prefs
        el.style.height = trayHeight(next)
        if (commit) changeTray(next)
      },
    })
  }
  // These don't change while bars move or the scale does, so they aren't redrawn for it.
  const chips = useMemo(() => loose.map(({ section, items }) => (
    <div key={section.id} data-unsorted={api.groups.get(section.id)?.unsorted || undefined} data-flip={'loose-' + section.id}>
      <h3>{section.title}</h3>
      {items.map(({ task, depth, parent, closed }) => (
        <div
          key={task.id}
          data-flip={'loose-' + task.id}
          {...api.selection.mark(task.id)}
          className={'loose' + (api.selected === task.id ? ' current' : '') + (held?.fromTray && held.id !== task.id && held.ids.has(task.id) ? ' lifted' : '') + (api.leaving.has(task.id) ? ' done' : '')}
          style={{ '--depth': depth } as CSSProperties}
          title={task.title}
          onPointerDown={(e) => latest.current(e, task)}
          onClick={() => api.open(task.id)}
        >
          {parent && (
            <button
              className="chev"
              aria-label={tr(closed ? 'Expand {title}' : 'Collapse {title}', { title: task.title })}
              aria-expanded={!closed}
              onClick={(e) => {
                e.stopPropagation()
                api.collapse(task.id, !closed)
              }}
            >
              <ChevronDown size={14} />
            </button>
          )}
          <Check on={api.leaving.has(task.id)} priority={task.priority} label={task.title} toggle={() => api.toggle(task.id)} />
          <span className="title">{task.title}</span>
        </div>
      ))}
    </div>
  )), [loose, api, held])
  if (!looseCount) return null
  return (
    <>
      <div
        className="g-grip"
        data-flip="g-grip"
        title={tr('Drag to resize')}
        onPointerDown={resizeTray}
        onDoubleClick={() => pref({ unscheduled: true, tray: defaults.tray })}
      />
      <section className="g-tray" data-flip="g-tray" ref={trayBox} style={{ height: trayHeight(prefs) }} aria-label={tr('Unscheduled')}>
        <header>
          <h2>{tr('Unscheduled')} <span className="num">{looseCount}</span></h2>
          <button
            className="icon"
            title={tr(prefs.unscheduled ? 'Hide Unscheduled' : 'Show Unscheduled')}
            aria-expanded={prefs.unscheduled}
            onClick={() => changeTray({ unscheduled: !prefs.unscheduled })}
          >
            <PanelBottom size={17} strokeWidth={1.75} />
          </button>
        </header>
        <div className="g-loose" inert={!prefs.unscheduled}>
          {chips}
        </div>
      </section>
    </>
  )
}
