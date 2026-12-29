import { useEffect, useEffectEvent } from 'react'
import { actionFor, defaultKeys, type Bindings } from './shortcuts'
import { cancelGesture } from './drag'
import { noteHistory } from './Note'
import { dateKey } from './model'
import type { Store } from './store'

export const typing = () => !!document.activeElement?.matches('input:not([type="range"]), textarea, [contenteditable="true"]')

/** Keyboard shortcuts and clicks in the application menu use the same actions.
 * Text fields retain their own clipboard, selection and editing history.
 */
export function useCommands(
  store: Store,
  keys: Bindings,
  setToday: (date: string) => void,
  finish: () => void,
  act: (name: string) => void,
) {
  const run = useEffectEvent((name: string) => {
    cancelGesture()
    if (name === 'undo' || name === 'redo') {
      if (noteHistory(name === 'undo')) return
      if (typing()) return void document.execCommand(name)
    }
    act(name === 'find' ? 'search' : name)
  })
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return
    if (e.key === 'Escape') return act('escape')
    if (!e.metaKey && !e.ctrlKey) return
    const name = actionFor(keys, e, 'App')
    if (!name) return
    if (typing() && (name === 'selectAll' || (
      (name === 'undo' || name === 'redo') && keys[name] === defaultKeys[name]
    ))) return
    e.preventDefault()
    if (!e.repeat || name === 'undo' || name === 'redo') run(name)
  })
  const leave = useEffectEvent((e: BeforeUnloadEvent) => {
    finish()
    if (!store.finish()) e.preventDefault()
  })
  useEffect(() => {
    const clock = () => setToday(dateKey())
    const tick = setInterval(clock, 30000)
    const off = window.fold?.onCommand(run)
    window.addEventListener('keydown', key)
    window.addEventListener('beforeunload', leave)
    window.addEventListener('blur', store.autosave)
    window.addEventListener('focus', clock)
    return () => {
      off?.()
      clearInterval(tick)
      window.removeEventListener('keydown', key)
      window.removeEventListener('beforeunload', leave)
      window.removeEventListener('blur', store.autosave)
      window.removeEventListener('focus', clock)
    }
  }, [store, setToday])
}
