import { useLayoutEffect, useRef, useState } from 'react'
import { ChartGantt, ChartPie, Columns3 } from 'lucide-react'
import type { View } from './model'
import { useApi } from './api'
import { locale, tr, type Label } from './language'
import { displayKey } from './shortcuts'
import { fadeAway } from './motion'

export const views: { id: View; label: Label; Icon: typeof Columns3 }[] = [
  { id: 'kanban', label: 'Kanban', Icon: Columns3 },
  { id: 'gantt', label: 'Gantt', Icon: ChartGantt },
  { id: 'radial', label: 'Radial', Icon: ChartPie },
]

export function ViewSwitch({ value, change }: { value: View; change: (view: View) => void }) {
  const { keys } = useApi()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    return () => fadeAway(el, { opacity: 0 })
  }, [])
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const on = ref.current!.querySelector<HTMLElement>('[aria-pressed="true"]')!
    setThumb({ left: on.offsetLeft, width: on.offsetWidth })
  }, [value, locale()])
  return (
    <div className="switch" role="group" aria-label={tr('Views')} ref={ref}>
      {thumb && <div className="thumb" style={thumb} />}
      {views.map(({ id, label, Icon }) => (
        <button key={id} className={id === value ? 'on' : ''} aria-pressed={id === value} title={`${tr(label)}  ${displayKey(keys[id])}`} onClick={() => change(id)}>
          <Icon size={14} strokeWidth={1.9} />
          {tr(label)}
        </button>
      ))}
    </div>
  )
}
