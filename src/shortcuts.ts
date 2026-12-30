import { tr } from './language'

// A shortcut can be reused when two actions are never active together.
export const commands = {
  new: ['General', 'New task', 'Mod+N'],
  newList: ['General', 'New list', 'Mod+Shift+N'],
  search: ['General', 'Search', 'Mod+K'],
  find: ['General', 'Search (alternate)', 'Mod+F'],
  settings: ['General', 'Settings', 'Mod+,'],
  undo: ['General', 'Undo', 'Mod+Z'],
  redo: ['General', 'Redo', 'Mod+Shift+Z'],
  duplicate: ['General', 'Duplicate task', 'Mod+D'],
  selectAll: ['General', 'Select all tasks', 'Mod+A'],
  sidebar: ['Views', 'Toggle sidebar', 'Mod+\\'],
  kanban: ['Views', 'Kanban', 'Mod+1'],
  gantt: ['Views', 'Gantt', 'Mod+2'],
  radial: ['Views', 'Radial', 'Mod+3'],
  openList: ['Lists', 'Open list', 'Enter'],
  renameList: ['Lists', 'Rename list', 'F2'],
  previous: ['Tasks', 'Previous task', 'ArrowUp'],
  next: ['Tasks', 'Next task', 'ArrowDown'],
  collapse: ['Tasks', 'Collapse subtasks', 'ArrowLeft'],
  expand: ['Tasks', 'Expand subtasks', 'ArrowRight'],
  open: ['Tasks', 'Open task', 'Enter'],
  toggle: ['Tasks', 'Complete or reopen', 'Space'],
  remove: ['Tasks', 'Move to Trash', 'Backspace'],
  indent: ['Tasks', 'Make subtask', 'Tab'],
  outdent: ['Tasks', 'Move up one level', 'Shift+Tab'],
  parent: ['Radial', 'Select parent', 'ArrowUp'],
  child: ['Radial', 'Select first child', 'ArrowDown'],
  previousSlice: ['Radial', 'Previous slice', 'ArrowLeft'],
  nextSlice: ['Radial', 'Next slice', 'ArrowRight'],
  addBeside: ['Radial', 'Add beside', 'Enter'],
  addInside: ['Radial', 'Add inside', 'Tab'],
  checkSlice: ['Radial', 'Complete slice', 'Space'],
  removeSlice: ['Radial', 'Delete slice', 'Backspace'],
  levelUp: ['Radial', 'One level up', '='],
  levelDown: ['Radial', 'One level down', '-'],
  bold: ['Notes', 'Bold', 'Mod+B'],
  italic: ['Notes', 'Italic', 'Mod+I'],
  code: ['Notes', 'Inline code', 'Mod+E'],
  link: ['Notes', 'Insert link', 'Mod+Shift+K'],
} as const

export type Command = keyof typeof commands
export type Bindings = Record<Command, string>
type Group = (typeof commands)[Command][0]
export const commandIds = Object.keys(commands) as Command[]
export const groups = [...new Set(commandIds.map((id) => commands[id][0]))]
export const defaultKeys = Object.fromEntries(commandIds.map((id) => [id, commands[id][2]])) as Bindings

const global = (group: Group) => group === 'General' || group === 'Views'
const reserved = new Set([
  'Mod+Q', 'Mod+W', 'Mod+M', 'Mod+H', 'Mod+Alt+H', 'Mod+C', 'Mod+X', 'Mod+V', 'Mod+Alt+Shift+V',
  'Mod+Shift+V', 'Mod+=', 'Mod+Shift+=', 'Mod+-', 'Mod+0', 'Mod+Tab', 'Mod+Space',
])
const supported = /^(Mod\+)?(Alt\+)?(Shift\+)?([A-Z0-9,.;/='\[\]\\\x60-]|Arrow(?:Left|Right|Up|Down)|Space|Enter|Backspace|Tab|F(?:[1-9]|1[0-2]))$/

export function conflict(keys: Bindings, id: Command, key: string) {
  const group = commands[id][0]
  if (!supported.test(key)) return tr('Try a letter, number, arrow or function key.')
  if ((global(group) || group === 'Notes') && !key.startsWith('Mod+')) return tr('Include {key} with this shortcut.', { key: displayKey('Mod') })
  if (reserved.has(key) || (key === 'Mod+A' && id !== 'selectAll')) return tr('This shortcut is reserved by the system or text editor.')
  const other = commandIds.find((item) => {
    const category = commands[item][0]
    return item !== id && keys[item] === key && (global(group) || global(category) || group === category)
  })
  if (other) return tr('Already used by {action}.', { action: tr(commands[other][1]) })
  return ''
}

export function readKeys(input: unknown): Bindings {
  const keys = { ...defaultKeys }
  if (!input || typeof input !== 'object') return keys
  for (const id of commandIds) {
    const key = Reflect.get(input, id)
    if (typeof key === 'string') keys[id] = key
  }
  // Validate together so exchanging bindings survives a restart.
  return commandIds.some((id) => conflict(keys, id, keys[id])) ? { ...defaultKeys } : keys
}

type KeyEvent = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>
const physical: Record<string, string> = {
  Equal: '=', Minus: '-', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';',
  Quote: "'", BracketLeft: '[', BracketRight: ']', Backquote: String.fromCharCode(96),
}
export function chord(e: KeyEvent) {
  if (['Meta', 'Control', 'Shift', 'Alt'].includes(e.key)) return ''
  const mod = e.metaKey || e.ctrlKey
  let key = e.key
  if (key === ' ') key = 'Space'
  else if (key === 'Delete') key = 'Backspace'
  else if (key === '+' && !mod && !e.altKey) return '='
  else if (physical[e.code]) key = physical[e.code]
  else if (e.code?.startsWith('Digit')) key = e.code.slice(5)
  else if (e.altKey && e.code?.startsWith('Key')) key = e.code.slice(3)
  else if (key.length === 1) key = key.toUpperCase()
  return (mod ? 'Mod+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + key
}

export function actionFor(keys: Bindings, e: KeyEvent, scope: 'App' | Exclude<Group, 'General' | 'Views'>) {
  const key = chord(e)
  return commandIds.find((id) => {
    const group = commands[id][0]
    return keys[id] === key && (scope === 'App' ? global(group) : group === scope)
  })
}

const symbols: Record<string, string> = {
  Mod: '⌘', Alt: '⌥', Shift: '⇧', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  '-': '−', Backspace: '⌫', Enter: '↩', Tab: '⇥',
}
export const isWindows = typeof navigator !== 'undefined' && navigator.platform.startsWith('Win')
export function displayKey(key: string, win = isWindows) {
  if (key === '=') return '+'
  if (key === '-') return '−'
  return key.split('+').map((s) => {
    if (s === 'Space') return tr('Space')
    if (!win) return symbols[s] ?? s
    if (s === 'Mod') return 'Ctrl'
    return s.startsWith('Arrow') ? symbols[s] : s
  }).join(win ? '+' : '')
}
export const accelerator = (key: string) => key.replace('Mod+', 'CmdOrCtrl+').replace('Arrow', '')
