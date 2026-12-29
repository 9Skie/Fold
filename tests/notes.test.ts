import test from 'node:test'
import assert from 'node:assert/strict'
import { shortRange } from '../src/dates'
import type { Attachment } from '../src/model'
import { attachmentText, formatSelection, insertAttachments, isImage } from '../src/note-text'

const photo: Attachment = { id: 'p_1', name: 'Picture [2] (a).png', type: 'image/png', size: 123 }
const paper: Attachment = { id: 'doc', name: 'Paper.pdf', type: 'application/pdf', size: 345 }

test('dropped files become escaped references, and only safe pictures are shown inline', () => {
  assert.equal(attachmentText(photo), '![Picture \\[2\\] (a).png](fold-asset://local/p_1)')
  assert.equal(attachmentText(paper), '[Paper.pdf](fold-asset://local/doc)')
  assert.equal(isImage({ ...photo, type: 'image/svg+xml' }), false)
})

test('formatting keeps the words selected, toggles off again, and escapes parentheses in links', () => {
  const bold = formatSelection('A word', 2, 6, '**')
  assert.equal(bold.body, 'A **word**')
  assert.equal(bold.body.slice(bold.start, bold.end), 'word')
  assert.deepEqual(formatSelection(bold.body, bold.start, bold.end, '**'), { body: 'A word', start: 2, end: 6 })
  const link = formatSelection('Open Notes', 5, 10, 'link', 'https://example.org/(notes)')
  assert.equal(link.body, 'Open [Notes](https://example.org/%28notes%29)')
  assert.equal(link.body.slice(link.start, link.end), 'https://example.org/%28notes%29')
})

test('dates read naturally and only mention the year when it is far away', () => {
  const today = '2026-12-28'
  const label = (date: string | null, endDate: string | null = null) => shortRange({ date, endDate }, today)
  assert.equal(label(null), '')
  assert.equal(label(today), 'Today')
  assert.equal(label('2026-12-29'), 'Tomorrow')
  assert.equal(label('2026-12-27'), 'Yesterday')
  assert.match(label('2026-12-25', '2026-12-28'), /^Dec 25\s–\s28$/)
  assert.equal(label('2026-12-31', '2027-01-02'), 'Dec 31 – Jan 2')
  assert.equal(label('2028-02-29'), 'Feb 29, 2028')
})

test('a paste preserves surrounding lines and keeps multiple files together', () => {
  const result = insertAttachments('Before\nAfter', 2, [photo, paper])
  assert.equal(result.from, 6)
  assert.equal(result.body, 'Before\n\n' + attachmentText(photo) + '\n\n' + attachmentText(paper) + '\n\nAfter')
  assert.equal(insertAttachments('', 0, [paper]).body, attachmentText(paper) + '\n')
})
