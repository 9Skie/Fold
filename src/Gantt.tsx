import type { CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { defaults } from './api'
import { pullEdge } from './drag'
import { GanttBars } from './GanttBars'
import { pixels, type Scale } from './ganttLayout'
import { GanttRail } from './GanttRail'
import { Dates, ROW } from './GanttTimeline'
import { GanttTray } from './GanttTray'
import { tr } from './language'
import { fadeAway } from './motion'
import { ColorKey } from './ui'
import { useGantt, type GanttOptions } from './useGantt'
import { useGanttDrag } from './useGanttDrag'
import './gantt.css'

const fades = (el: HTMLElement | null) => () => fadeAway(el!)

export function Gantt(options: GanttOptions) {
  const { prefs, pref, listId } = options
  const { scale } = prefs
  const chart = useGantt(options)
  const carry = useGanttDrag(chart)
  const { api, today, host, total, hover, unhover, wire } = chart
  const { scroller, rail, origin, end, seen, away, px, x, room, look, goTo } = chart.timeline
  return (
    <div className="gantt" ref={host} style={{ '--names': prefs.names + 'px' } as CSSProperties}>
      {api.slot && createPortal(<ColorKey />, api.slot)}
      <div className="g-scroll" ref={scroller} onScroll={look}>
        <div className="g-canvas" style={{ width: `calc(var(--rail) + ${(end - origin + 1) * px}px)` }}>
          <div className="g-head">
            <div className="g-corner" role="group" aria-label={tr('Time scale')}>
              {(Object.keys(pixels) as Scale[]).map((s) => (
                <button key={s} aria-pressed={s === scale} onClick={() => pref({ scale: s })}>{tr(s)}</button>
              ))}
            </div>
            <div className="g-dates">
              <Dates language={prefs.language} px={px} origin={origin} from={seen[0]} until={seen[1]} today={today} />
            </div>
          </div>
          <div className="g-body" style={{ height: (total + 1) * ROW + 40 }} onPointerMove={hover} onPointerLeave={unhover}>
            <GanttRail chart={chart} carry={carry} listId={listId} />
            <GanttBars chart={chart} />
          </div>
        </div>
      </div>
      <div
        className="g-edge"
        title={tr('Drag to resize')}
        onPointerDown={(e) => pullEdge(e, {
          from: rail.current!.offsetWidth,
          min: 160,
          max: Math.max(160, Math.min(420, host.current!.clientWidth / 2)),
          apply: (width) => host.current!.style.setProperty('--names', width + 'px'),
          keep: (names) => pref({ names }),
        })}
        onDoubleClick={() => pref({ names: defaults.names })}
      />
      {away !== 0 && (
        <button
          key={away}
          ref={fades}
          className={'g-today ' + (away < 0 ? 'left' : 'right')}
          onClick={() => goTo(x(today) - room() / 2, scroller.current!.scrollTop)}
        >
          {away < 0 && <ChevronLeft size={14} />}
          {tr('Today')}
          {away > 0 && <ChevronRight size={14} />}
        </button>
      )}
      <GanttTray chart={chart} carry={carry} prefs={prefs} pref={pref} />
      {wire && !wire.to && <div className="g-hint" ref={fades}>{tr('Drop on the task that comes after')}</div>}
    </div>
  )
}
