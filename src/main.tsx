import { Recovery } from './Recovery'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './App'
import { setLanguage } from './language'
import type { Data } from './model'
import { readLibrary } from './store'
import { savedPrefs } from './usePreferences'

if (window.fold && /Mac/.test(navigator.platform)) document.documentElement.classList.add('mac')
// Focus rings are for keyboard navigation only.
const byKeyboard = (on: boolean) => document.documentElement.classList.toggle('by-keyboard', on)
window.addEventListener('pointerdown', () => byKeyboard(false), true)
window.addEventListener('keydown', (e) => {
  const typing = (e.target as Element).matches?.('input, textarea, [contenteditable]')
  if (e.key === 'Tab' || (e.key.startsWith('Arrow') && !typing)) byKeyboard(true)
}, true)

setLanguage(savedPrefs().language)
const root = createRoot(document.getElementById('root')!)
const openLibrary = (data?: Data) => root.render(<App initial={readLibrary(data)} />)
try {
  openLibrary()
} catch (error) {
  root.render(<Recovery error={error} openLibrary={openLibrary} />)
}
