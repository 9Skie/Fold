import { useCallback, useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { defaults, type Prefs } from './api'
import { setLanguage } from './language'
import { calm } from './motion'

export function savedPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem('fold-prefs') || '{}')
    // Skips anything an older version stored differently.
    const same = (a: unknown, b: unknown) => typeof a === typeof b && Array.isArray(a) === Array.isArray(b)
    return Object.fromEntries(
      Object.entries(defaults).map(([key, value]) => [key, same(saved[key], value) ? saved[key] : value]),
    ) as Prefs
  } catch {
    return defaults
  }
}

/** The whole window changes at once, under a picture of how it just looked. The picture fades. */
function crossfade(change: () => void) {
  if (calm()) return change()
  const root = document.documentElement
  root.style.viewTransitionName = 'root'
  document.startViewTransition(() => {
    // Only the old look is a picture. The window under it stays live.
    root.style.viewTransitionName = 'none'
    change()
  })
}

let painted = ''
function paint(theme: string) {
  if (theme === painted) return
  const root = document.documentElement
  const change = () => {
    // Rows and buttons fade their own colors on hover. Here they would lag behind.
    root.classList.add('repaint')
    root.dataset.theme = theme
    getComputedStyle(document.body).color
    root.classList.remove('repaint')
    window.fold?.background(getComputedStyle(root).getPropertyValue('--bg').trim())
  }
  const opening = !painted
  painted = theme
  if (opening) change()
  else crossfade(change)
}

export function usePreferences() {
  const [prefs, setPrefs] = useState(savedPrefs)
  const pref = useCallback((patch: Partial<Prefs>) => {
    const change = () => setPrefs((p) => ({ ...p, ...patch }))
    const { language } = patch
    if (!language) return change()
    crossfade(() => {
      setLanguage(language)
      flushSync(change)
    })
  }, [])

  useLayoutEffect(() => {
    const light = matchMedia('(prefers-color-scheme: light)')
    const apply = () => paint(prefs.theme === 'system' ? (light.matches ? 'light' : 'dark') : prefs.theme)
    apply()
    light.addEventListener('change', apply)
    localStorage.setItem('fold-prefs', JSON.stringify(prefs))
    return () => light.removeEventListener('change', apply)
  }, [prefs])

  return { prefs, pref }
}
