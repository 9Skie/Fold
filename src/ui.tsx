import {
  useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKey, type MouseEvent, type ReactNode,
} from 'react'
import type { Priority } from './model'
import { tr } from './language'
import { fadeAway } from './motion'

/** Only groups with contributing work show a percentage. */
export function Share({ percent }: { percent?: number | null }) {
  return percent == null ? null : <span className="share">{percent}%</span>
}

export function Check({ on, priority = 0, label, toggle }: {
  on: boolean
  priority?: Priority
  label: string
  toggle: () => void
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={tr(on ? 'Reopen {title}' : 'Complete {title}', { title: label })}
      className={`check p${priority}${on ? ' on' : ''}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        toggle()
      }}
    >
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M1.6 5.3 4 7.6 8.4 2.6" />
      </svg>
    </button>
  )
}

const colors = {
  upcoming: ['Upcoming', 'Upcoming: starts later'],
  active: ['Active', 'Active: going on now'],
  waiting: ['Waiting', 'Waiting: comes after a task that isn’t finished'],
  overdue: ['Overdue', 'Overdue: its last day has passed'],
} as const
export const meaning = (status: string) => {
  const color = colors[status as keyof typeof colors]
  return color && tr(color[1])
}
/** What the colors mean, in the top bar. `plain` where tasks don't show how far along they are. */
export function ColorKey({ plain }: { plain?: boolean }) {
  const ref = useRef<HTMLUListElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    return () => fadeAway(el)
  }, [])
  return (
    <ul className={'color-key' + (plain ? ' plain' : '')} aria-label={tr('What the colors mean')} ref={ref}>
      {Object.entries(colors).map(([status, [name]]) => <li key={status} className={status} title={meaning(status)}>{tr(name)}</li>)}
    </ul>
  )
}

/** Text that turns into a field in the same spot. Enter or clicking away saves, Escape cancels. */
export function Rename({ value, label, type, save, close }: {
  value: string
  label: string
  /** Every change on the way. */
  type?: (text: string) => void
  save: (text: string) => void
  close: () => void
}) {
  const settled = useRef(false)
  const settle = (text: string | null) => {
    if (settled.current) return
    settled.current = true
    const next = text?.trim()
    if (next && next !== value) save(next)
    close()
  }
  return (
    <input
      className="rename"
      autoFocus
      aria-label={label}
      placeholder={label}
      defaultValue={value}
      maxLength={200}
      onFocus={(e) => e.target.select()}
      onInput={(e) => type?.(e.currentTarget.value.trim())}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => settle(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        e.stopPropagation()
        if (e.key === 'Enter') settle(e.currentTarget.value)
        if (e.key === 'Escape') settle(null)
      }}
    />
  )
}

/** The second press of a double-click leaves the cursor where the first one put it. */
export const keepFocus = (e: MouseEvent) => {
  if (e.detail > 1) e.preventDefault()
}

export type Anchor = Element | { x: number; y: number }

/** Opens beside whatever was clicked, stays inside the window, closes on Escape or a click elsewhere. */
export function Popover({ anchor, close, children, className = '', align = 'start', label }: {
  anchor: Anchor
  close: () => void
  children: ReactNode
  className?: string
  align?: 'start' | 'end'
  label: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<CSSProperties>({ opacity: 0 })
  useLayoutEffect(() => {
    const el = ref.current!
    return () => fadeAway(el)
  }, [])
  useLayoutEffect(() => {
    const el = ref.current!
    const place = () => {
      const w = el.offsetWidth
      const h = el.offsetHeight
      const box = anchor instanceof Element
        ? anchor.getBoundingClientRect()
        : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y }
      const below = box.bottom + 6
      const above = box.top - h - 6
      const up = below + h > innerHeight - 10 && above > 10
      const left = align === 'end' ? box.right - w : box.left
      setStyle({
        left: Math.max(10, Math.min(left, innerWidth - w - 10)),
        top: Math.max(10, Math.min(up ? above : below, innerHeight - h - 10)),
        // It opens from the corner it hangs on, and closes back into it.
        transformOrigin: `${up ? 'bottom' : 'top'} ${align === 'end' ? 'right' : 'left'}`,
      })
    }
    place()
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[autofocus],input') ?? el).focus()
    const watch = new ResizeObserver(place)
    watch.observe(el)
    return () => watch.disconnect()
  }, [anchor, align])
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || (anchor instanceof Element && anchor.contains(t))) return
      close()
    }
    // Listens on the window, so Escape works even after the focused button has gone away.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', close)
    }
  }, [close, anchor])
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      data-quiet-focus
      className={'popover ' + className}
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        const items = [...ref.current!.querySelectorAll<HTMLElement>('.menu-item')]
        if (!items.length) return
        e.preventDefault()
        const i = items.indexOf(document.activeElement as HTMLElement)
        items[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + items.length) % items.length].focus()
      }}
    >
      {children}
    </div>
  )
}

export function Modal({ title, close, children, className = '' }: {
  title: string
  close: () => void
  children: ReactNode
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => {
      fadeAway(el)
      // Closing hands the keyboard back to where it was.
      el.close()
      el.setAttribute('open', '')
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={'modal ' + className}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        const b = ref.current!.getBoundingClientRect()
        if (e.target === ref.current && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) close()
      }}
    >
      {children}
    </dialog>
  )
}

/** A short message at the bottom. */
export function Toast({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    return () => fadeAway(el, { opacity: 0, translate: '0 6px' })
  }, [])
  return <div ref={ref} className="toast" role="status">{children}</div>
}

/* Fields that add something. Everywhere, each adds one and then lets go of the keyboard. */

/** Leaving a field moves what is under it. Whatever is being pressed is let go first, and still gets its click. */
function onceLetGo(run: () => void) {
  // Undo in a message is about what came before, so that click goes first.
  if (document.querySelector('.toast:active')) window.addEventListener('pointerup', () => setTimeout(run), { once: true })
  else if (document.querySelector(':active')) window.addEventListener('pointerup', run, { once: true, capture: true })
  else run()
}

/** Pressed twice or held down, an Enter that adds something counts once. Whoever has the keyboard next doesn't hear the rest. */
function onlyOnce(enter: ReactKey) {
  const rest = (e: Event) => {
    const { key, repeat } = e as KeyboardEvent
    if (key === 'Enter' && (repeat || e.timeStamp - enter.timeStamp < 400)) return e.stopImmediatePropagation()
    for (const name of ['keydown', 'pointerdown']) window.removeEventListener(name, rest, true)
  }
  for (const name of ['keydown', 'pointerdown']) window.addEventListener(name, rest, true)
}

/** `end` gets what was typed, or nothing after Escape. `keys` says whether a key ended it, or a press somewhere else. */
const oneField = (end: (text: string, keys: boolean, input: HTMLInputElement) => void) => ({
  onKeyDown(e: ReactKey<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.repeat || (e.key !== 'Enter' && e.key !== 'Escape')) return
    // It ends here. Radial takes any key that nobody else has, and Enter would add another task there.
    e.stopPropagation()
    if (e.key === 'Enter') onlyOnce(e)
    end(e.key === 'Enter' ? e.currentTarget.value.trim() : '', true, e.currentTarget)
  },
  onBlur(e: { target: HTMLInputElement }) {
    const input = e.target
    onceLetGo(() => {
      // Another window has the keyboard. The field is still open.
      if (document.activeElement !== input) end(input.value.trim(), false, input)
    })
  },
})
/** The icon beside a field is part of it. Pressing it doesn't leave the field. */
const stayInside = (e: MouseEvent<HTMLLabelElement>) => {
  if (e.target !== e.currentTarget.control) e.preventDefault()
}

/** A field that looks like a button until you click it. */
export function Adder({ placeholder, label = placeholder, add, icon, className = '', id }: {
  placeholder: string
  label?: string
  add: (text: string) => void
  icon: ReactNode
  className?: string
  id?: string
}) {
  return (
    <label className={'adder ' + className} onMouseDown={stayInside}>
      {icon}
      <input
        id={id}
        placeholder={placeholder}
        aria-label={label}
        maxLength={1200}
        {...oneField((text, keys, input) => {
          input.value = ''
          if (keys) input.blur()
          if (text) add(text)
        })}
      />
    </label>
  )
}

/** A field that is only there while you name one thing. `keys` says whether a key ended it, so the keyboard can go back to where it was. */
export function OneMore({ placeholder, label, icon, end, ...rest }: {
  placeholder: string
  label: string
  icon: ReactNode
  end: (text: string, keys: boolean) => void
} & Omit<React.ComponentProps<'label'>, 'onMouseDown'>) {
  return (
    <label onMouseDown={stayInside} {...rest}>
      {icon}
      <input autoFocus placeholder={placeholder} aria-label={label} maxLength={1200} {...oneField((text, keys) => end(text, keys))} />
    </label>
  )
}
