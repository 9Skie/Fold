import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INBOX } from '../src/model'
import { blank, createList, createTask, toggleCompletion, trashItem } from '../src/operations'
import { indexPlaces, searchLibrary } from '../src/queries'

test('search ranks lists, open titles, notes and completed tasks in stable order', () => {
  const data = blank()
  const list = createList(data, 'Blue · Sky', ['Studies'])
  const column = data.sections[1].id
  const note = createTask(column, 'Blue', null, { body: 'Sky' })
  const done = createTask(INBOX, 'Sky blue')
  const first = createTask(INBOX, 'Blue sky')
  const last = createTask(column, 'A blue sky')
  const hidden = createTask(column, 'Blue SKY in Trash')
  data.tasks.push(note, done, first, last, hidden)
  toggleCompletion(data, done.id)
  trashItem(data, hidden.id)
  const place = indexPlaces(data)
  const hits = searchLibrary(data, ' SKY   blue ', place)
  assert.deepEqual(hits.map((h) => h.id), [list.id, first.id, last.id, note.id, done.id])
  assert.deepEqual(hits.map((h) => h.note), ['', 'Inbox', 'Blue · Sky · Studies', 'Blue · Sky · Studies', 'Completed'])
  assert.deepEqual(searchLibrary(data, '  ', place), [])
})

test('a full page of note matches cannot hide later title matches', () => {
  const data = blank()
  const notes = Array.from({ length: 60 }, (_, i) => createTask(INBOX, String(i), null, { body: 'Needle' }))
  const titles = Array.from({ length: 50 }, (_, i) => createTask(INBOX, 'Needle ' + i))
  data.tasks.push(...notes, ...titles)
  const hits = searchLibrary(data, 'needle', indexPlaces(data))
  assert.deepEqual(hits.map((h) => h.id), titles.slice(0, 40).map((t) => t.id))
})
