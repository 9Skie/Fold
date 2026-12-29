import { test } from 'node:test'
import assert from 'node:assert/strict'
import { actionFor, accelerator, chord, conflict, defaultKeys, displayKey, readKeys } from '../src/shortcuts'

const event = (key: string, code: string, metaKey = false, shiftKey = false, altKey = false) =>
  ({ key, code, metaKey, shiftKey, altKey, ctrlKey: false })

test('key normalization handles shifted punctuation, both Delete keys and Option', () => {
  assert.equal(chord(event('+', 'Equal', false, true)), '=')
  assert.equal(chord(event('Delete', 'Delete')), 'Backspace')
  assert.equal(chord(event('å', 'KeyA', true, false, true)), 'Mod+Alt+A')
  assert.equal(chord(event('!', 'Digit1', true, true)), 'Mod+Shift+1')
  assert.equal(displayKey(defaultKeys.levelDown, false), '−')
  assert.equal(accelerator('Mod+Shift+ArrowRight'), 'CmdOrCtrl+Shift+Right')
  const key = event('Tab', 'Tab')
  assert.equal(actionFor(defaultKeys, key, 'Radial'), 'addInside')
  assert.equal(actionFor(defaultKeys, key, 'Tasks'), 'indent')
  assert.equal(actionFor(defaultKeys, key, 'App'), undefined)
})

test('the same shortcut bindings work with Control on Windows and Command on Mac', () => {
  const control = { ...event('N', 'KeyN', false, true), ctrlKey: true }
  assert.equal(actionFor(defaultKeys, control, 'App'), 'newList')
  assert.equal(displayKey(defaultKeys.newList, true), 'Ctrl+Shift+N')
  assert.equal(displayKey(defaultKeys.newList, false), '⌘⇧N')
  assert.equal(displayKey('Mod+Alt+ArrowLeft', true), 'Ctrl+Alt+←')
  assert.equal(displayKey('Backspace', true), 'Backspace')
  assert.equal(displayKey(defaultKeys.levelDown, true), '−')
})

test('readKeys accepts swaps and rejects bad, overlapping or reserved bindings', () => {
  const swapped = { ...defaultKeys, new: defaultKeys.search, search: defaultKeys.new }
  assert.deepEqual(readKeys(swapped), swapped)
  for (const key of ['Mod+C', 'Mod+Q', 'Mod+K', 'J', 'Mod+Unknown'])
    assert.deepEqual(readKeys({ new: key }), defaultKeys)
  assert.equal(conflict(defaultKeys, 'open', 'Mod+N'), 'Already used by New task.')
  assert.equal(conflict(defaultKeys, 'open', 'Enter'), '')
  assert.equal(conflict(defaultKeys, 'open', 'Mod+B'), '')
})
