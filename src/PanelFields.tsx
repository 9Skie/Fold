import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useApi } from './api'
import { tr } from './language'
import type { Task } from './model'
import { EASE, calm, capture, play } from './motion'
import { Check } from './ui'

export function Title({ id, value, change }: { id: string; value: string; change: (title: string) => void }) {
  const api = useApi()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <textarea
      className="panel-name"
      aria-label={tr('Title')}
      rows={1}
      value={draft ?? value}
      ref={(el) => {
        if (!el || api.naming !== id || el.dataset.named) return
        el.dataset.named = 'yes'
        el.focus({ preventScroll: true })
        el.select()
      }}
      onChange={(e) => {
        const text = e.target.value.replace(/\s*\n\s*/g, ' ')
        setDraft(text)
        if (text.trim()) change(text.trim())
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.blur()
        document.querySelector<HTMLElement>('[data-wheel]')?.focus()
      }}
    />
  )
}

/** A click or a key glides there. While you drag, it is exactly where the pointer is. */
export function Progress({ value, change }: { value: number; change?: (value: number) => void }) {
  const [held, setHeld] = useState(false)
  const from = useRef(0)
  return (
    <div className="progress" title={change ? undefined : tr('Worked out from what’s inside')}>
      <div className={'bar' + (held ? ' held' : '')} style={{ '--at': value + '%' } as CSSProperties}>
        <input
          type="range"
          aria-label={tr('Progress')}
          min={0}
          max={100}
          value={value}
          disabled={!change}
          onChange={(e) => change?.(Number(e.target.value))}
          onPointerDown={(e) => { from.current = e.clientX }}
          onPointerMove={(e) => {
            if (!e.buttons) setHeld(false)
            else if (Math.abs(e.clientX - from.current) > 2) setHeld(true)
          }}
          onPointerUp={() => setHeld(false)}
        />
        <i />
      </div>
      <span className="tnum">{value}%</span>
    </div>
  )
}

/** Its neighbours slide aside when the text gets longer, and the text opens up at the same pace. */
export function Chip({ id, label, icon, set, ...rest }: {
  id: string
  label: string
  icon: ReactNode
  set?: boolean
} & React.ComponentProps<'button'>) {
  const ref = useRef<HTMLButtonElement>(null)
  const width = useRef(0)
  useLayoutEffect(() => {
    const el = ref.current!
    const more = width.current ? el.offsetWidth - width.current : 0
    width.current = el.offsetWidth
    if (more > 0 && !calm()) {
      el.animate([{ clipPath: `inset(0 ${more}px 0 0 round 7px)` }, { clipPath: 'inset(0 0 0 0 round 7px)' }], { duration: 240, easing: EASE })
    }
  }, [label])
  return (
    <button ref={ref} data-flip={id} className={'chip' + (set ? ' set' : '')} {...rest}>
      {icon}
      {label}
    </button>
  )
}

/** Completed history stays accessible independently of active progress. */
export function Finished({ id, tasks, retired = 0 }: { id: string; tasks: Task[]; retired?: number }) {
  const api = useApi()
  const [open, setOpen] = useState(false)
  useLayoutEffect(play, [open])
  const shown = tasks.filter((t) => t.doneAt && !t.deletedAt)
  // Deleting a finished task doesn't undo the work, so it's still part of the number.
  const count = tasks.filter((t) => t.doneAt).length + retired
  if (!shown.length && open) setOpen(false)
  if (!count) return null
  return (
    <>
      <button
        className="sub finished"
        data-flip={`panel-${id}-finished`}
        aria-expanded={shown.length ? open : undefined}
        disabled={!shown.length}
        onClick={() => {
          capture()
          setOpen(!open)
        }}
      >
        <ChevronRight size={14} />
        {tr('{n} completed', { n: count })}
      </button>
      {open && shown.map((t) => (
        <div key={t.id} className="sub done" data-flip={'panel-' + t.id}>
          <Check on={!api.leaving.has(t.id)} priority={t.priority} label={t.title} toggle={() => api.toggle(t.id)} />
          <button className="name" onClick={() => api.open(t.id)}>{t.title}</button>
        </div>
      ))}
    </>
  )
}
