import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { defaults } from './api'
import { tr } from './language'
import { pullEdge } from './drag'
import { holdPlace } from './Note'

/** So wide that a date, a priority and dependencies fit on one line. */
const NARROWEST = 380

/**
 * Slides open beside the view. The last task stays visible while it slides shut,
 * and underneath the next one until that has faded in.
 */
export function PanelTrack({ id, wide, width, resize, children }: {
  id: string | null
  wide: boolean
  width: number
  resize: (width: number) => void
  children: (id: string) => ReactNode
}) {
  const [sheets, setSheets] = useState<{ id: string; key: number }[]>([])
  const top = sheets.at(-1)
  if (id && id !== top?.id) setSheets([...sheets, { id, key: (top?.key ?? 0) + 1 }])
  // It also leaves the way it was, without wrapping its text again.
  const [full, setFull] = useState(wide)
  if (id && wide !== full) setFull(wide)
  const track = useRef<HTMLDivElement>(null)
  const pull = (size: number) => {
    const release = holdPlace(track.current!)
    track.current!.style.setProperty('--panel', size + 'px')
    release()
  }
  return (
    <div
      ref={track}
      className={'panel-track' + (full ? ' full' : '')}
      data-size={!id ? 'closed' : wide ? 'wide' : 'open'}
      inert={!id}
      style={{ '--panel': Math.max(NARROWEST, width) + 'px' } as CSSProperties}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && !id) setSheets([])
      }}
    >
      {sheets.map(({ id, key }) => (
        <div
          key={key}
          className="sheet"
          inert={key !== top!.key}
          aria-hidden={key !== top!.key}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) setSheets((all) => all.filter((s) => s.key >= key))
          }}
        >
          {children(id)}
        </div>
      ))}
      {id && !wide && (
        <div
          className="panel-edge"
          title={tr('Drag to resize')}
          onPointerDown={(e) => pullEdge(e, {
            from: track.current!.offsetWidth,
            min: NARROWEST,
            max: track.current!.parentElement!.offsetWidth - 300,
            toward: -1,
            apply: pull,
            keep: resize,
          })}
          onDoubleClick={() => {
            pull(defaults.panel)
            resize(defaults.panel)
          }}
        />
      )}
    </div>
  )
}
