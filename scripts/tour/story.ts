import type { Locator } from '@playwright/test'
import { addDays, type Patch } from '../../src/model'
import { blank, createList, createTask, reconcile } from '../../src/operations'
import { groupKey } from '../../src/ganttLayout'
import type { Film, Scene } from './film'

const TODAY = '2027-03-10'
const d = (n: number) => addDays(TODAY, n)

/** A small life in the middle of things. */
export function opening(): Scene {
  const data = blank()
  const list = (title: string, ...columns: string[]) => {
    const { id } = createList(data, title, ['Unsorted', ...columns])
    return data.sections.filter((s) => s.listId === id)
  }
  const add = (column: { id: string }, title: string, patch: Patch = {}, parent?: string) => {
    const task = createTask(column.id, title, parent, patch)
    data.tasks.push(task)
    return task.id
  }

  const inbox = data.sections[0]
  add(inbox, 'Fix the kitchen tap')
  add(inbox, 'Return the library books')
  add(inbox, 'Call the dentist')

  const [later, script, shoot, edit] = list('Short film', 'Script', 'Shoot', 'Edit')
  add(later, 'Design a poster')
  add(later, 'Look up festivals')
  add(later, 'Thank everyone')
  const draft = add(script, 'Finish the script', { priority: 2 })
  add(script, 'First act', { progress: 100 }, draft)
  const second = add(script, 'Second act', {}, draft)
  add(script, 'The chase', { progress: 60 }, second)
  add(script, 'The phone call', { progress: 20 }, second)
  add(script, 'Ending', { progress: 10 }, draft)
  const board = add(script, 'Draw the storyboard')
  add(script, 'Opening', { progress: 80 }, board)
  add(script, 'Rooftop scene', { progress: 20 }, board)
  add(shoot, 'Ask for permits', { progress: 100 })
  add(shoot, 'Cast two actors', { progress: 70, date: d(-6), endDate: d(-2) })
  add(shoot, 'Find locations', { progress: 60, date: d(-2), endDate: d(1) })
  const gear = add(shoot, 'Rent the gear')
  add(shoot, 'Camera', { progress: 50 }, gear)
  add(shoot, 'Lights', {}, gear)
  add(shoot, 'Film day one', { date: d(5) })
  add(shoot, 'Film day two', { date: d(6) })
  add(edit, 'Rough cut', { date: d(8), endDate: d(10) })
  add(edit, 'Color and sound', { date: d(12), endDate: d(14) })
  add(edit, 'Pick the music', { progress: 30 })
  add(edit, 'Titles')

  const [, kitchen, garden] = list('Home', 'Kitchen', 'Garden')
  add(kitchen, 'Paint the shelves', { progress: 40 })
  add(kitchen, 'Replace the lamp', { date: d(0) })
  add(garden, 'Order seeds', { date: d(2) })
  add(garden, 'Build a raised bed', { date: d(10), endDate: d(12) })
  add(garden, 'Trim the hedge')

  const [, book, see] = list('Lisbon', 'Book', 'See')
  add(book, 'Book the flights', { date: d(0), priority: 1 })
  add(book, 'Choose a hotel', { date: d(6), endDate: d(8) })
  add(see, 'Ride the old tram')
  add(see, 'Day trip to Sintra')
  reconcile(data)

  const prefs = { collapsed: [groupKey(later.id), groupKey(script.id)], tray: 168 }
  return { library: data, storage: { 'fold-prefs': JSON.stringify(prefs) }, at: { x: 900, y: 520 } }
}

/** The parts of the app the walkthrough touches, by the names you see. */
const parts = ({ app }: Film) => ({
  row: (title: string) => app.locator(`.view:not([inert]) [data-row][aria-label="${title}"]`),
  name: (title: string) => app.locator(`.view:not([inert]) [data-row][aria-label="${title}"] .title`),
  check: (title: string) => app.locator(`.view:not([inert]) [aria-label="Complete ${title}"]`),
  column: (title: string) => app.locator(`.column[aria-label="${title}"]`),
  side: (title: string) => part(app.locator('.side-row', { hasText: title }), 0.42, 0.5),
  menu: (text: string) => part(app.locator('.popover .menu-item', { hasText: text }).first(), 0.45, 0.5),
  view: (name: string) => app.locator('.switch button', { hasText: name }),
  bar: (title: string) => app.locator(`.g-bar[data-title="${title}"]`),
  slice: (title: string) => app.locator(`.slice[aria-label^="${title},"] text`).first(),
  button: (name: string) => app.locator(`[aria-label="${name}"]:not([inert] *)`),
  panel: app.locator('.panel-track .sheet').last(),
})
const right = { button: 'right' } as const
const part = (of: Locator, x: number, y: number): [Locator, number, number] => [of, x, y]

export const sections: { name: string; play: (film: Film) => Promise<void> }[] = [
  {
    name: 'Inbox',
    async play(f) {
      const { name, side, menu, button, column } = parts(f)
      await f.card('Fold', 'A short walkthrough')
      await f.done()
      await f.stage(`card.className = 'off'`)
      await f.wait(0.4)
      await f.say('New tasks start in the Inbox.')
      await f.wait(0.5)
      await f.stage(`pointer.className = ''`)
      await f.look({ x: 0, y: 0 }, 1.25, 1.1)
      await f.click(part(button('Add task to Inbox'), 0.3, 0.5))
      await f.type('Rent a tripod')
      await f.wait(0.3)
      await f.press('Enter')
      await f.wait(0.9)
      await f.say('Right-click one and choose a list. It flies over.')
      await f.wait(0.6)
      await f.click(part(name('Rent a tripod'), 0.12, 0.7), right)
      await f.wait(0.7)
      await f.click(menu('Short film'))
      await f.wait(1.3)
      await f.say('Or drag it there. It waits in the list’s Unsorted column.')
      await f.wait(0.6)
      await f.drag(part(name('Fix the kitchen tap'), 0.1, 0.5), side('Home'))
      await f.wait(1.3)
      await f.say('Press + for a new list, then give it columns.')
      await f.wait(0.4)
      await f.click(button('New list'))
      await f.wait(0.3)
      await f.type('Books')
      await f.wait(0.25)
      await f.press('Enter')
      await f.wait(0.5)
      await f.click(part(f.app.locator('#column-adder'), 0.3, 0.5))
      await f.type('To read')
      await f.wait(0.25)
      await f.press('Enter')
      await f.wait(0.6)
      await f.say('Double-click a name to change it.')
      await f.look()
      await f.click(part(column('To read').locator('h2'), 0.4, 0.5), { count: 2 })
      await f.wait(0.3)
      await f.type('Reading now')
      await f.wait(0.25)
      await f.press('Enter')
      await f.wait(0.8)
    },
  },
  {
    name: 'Kanban',
    async play(f) {
      const { row, name, side, menu, check } = parts(f)
      await f.say('Every list has three views. This is Kanban.')
      await f.wait(0.2)
      await f.click(side('Short film'))
      await f.wait(1)
      await f.say('Drag tasks to where they belong.')
      await f.wait(0.4)
      await f.drag(part(name('Design a poster'), 0.2, 0.5), part(row('Draw the storyboard'), 0.4, 0))
      await f.wait(1)
      await f.say('Drop one on another to make it a subtask.')
      await f.wait(0.4)
      await f.drag(part(name('Rent a tripod'), 0.2, 0.5), part(row('Rent the gear'), 0.45, 0.5))
      await f.wait(1.1)
      await f.say('Right-click one to set its priority.')
      await f.wait(0.2)
      await f.click(part(name('Film day one'), 0.4, 0.6), right)
      await f.wait(0.6)
      await f.click(menu('Medium'))
      await f.wait(1)
      await f.say('Check it off when it’s done.')
      await f.wait(0.2)
      await f.click(check('Ask for permits'))
      await f.wait(1.2)
    },
  },
  {
    name: 'Tasks',
    async play(f) {
      const { app } = f
      const { name, panel, button } = parts(f)
      await f.say('Click a task to open it.')
      await f.wait(0.2)
      await f.click(part(name('Draw the storyboard'), 0.5, 0.5))
      await f.wait(1.2)
      await f.say('Break it into subtasks.')
      await f.wait(0.2)
      await f.click(part(panel.locator('.sub.add'), 0.3, 0.5))
      await f.type('Last shot')
      await f.wait(0.2)
      await f.press('Enter')
      await f.wait(0.9)
      await f.say('Set how far along each one is. The rest adds up.')
      await f.wait(0.2)
      await f.click(part(panel.locator('.sub .name', { hasText: 'Rooftop scene' }), 0.2, 0.5))
      await f.wait(0.7)
      const progress = panel.locator('.bar')
      await f.drag(part(progress, 0.2, 0.5), part(progress, 0.7, 0.5))
      await f.wait(1.1)
      await f.say('Give it a day, or drag over several.')
      await f.wait(0.2)
      await f.click(panel.locator('.chip', { hasText: 'Date' }))
      await f.wait(0.6)
      await f.drag(app.locator('[data-day="2027-03-11"]'), app.locator('[data-day="2027-03-13"]'))
      await f.wait(0.8)
      await f.press('Escape')
      await f.wait(0.3)
      await f.say('Notes are Markdown, formatted as you type.')
      await f.click(part(panel.locator('.note'), 0.4, 0.12))
      await f.look(part(panel, 0.5, 0.62), 1.3125)
      await f.type('## Rooftop at dusk\nStart **wide**, end on the phone.\n- No dialogue\nWait for the lights')
      await f.wait(0.7)
      await f.say('Drop in pictures and files.')
      await f.wait(0.2)
      await f.bring('storyboard.svg', part(panel.locator('.note'), 0.5, 0.6))
      await f.wait(1.4)
      await f.look()
      await f.click(button('Close'))
      await f.wait(0.7)
    },
  },
  {
    name: 'Gantt',
    async play(f) {
      const { view, bar, button } = parts(f)
      /** The middle of a day in March. */
      const day = async (n: number) => (await f.point(part(bar('Film day one'), 0, 0))).x + (n - 15) * 40 + 18
      await f.say('Gantt shows the same tasks over time.')
      await f.wait(0.2)
      await f.click(view('Gantt'))
      await f.wait(1)
      await f.say('Drag over some days to add a task there.')
      await f.wait(0.3)
      const { y } = await f.point(button('Add task to Shoot'))
      await f.drag({ x: await day(12), y }, { x: await day(14), y })
      await f.type('Rehearse')
      await f.wait(0.25)
      await f.press('Enter')
      await f.wait(0.9)
      await f.say('Move a bar by its middle. Pull an end to make it longer.')
      await f.wait(0.3)
      const two = await f.point(bar('Film day two'))
      await f.drag(two, { x: two.x + 40, y: two.y })
      await f.wait(0.3)
      const end = await f.point(part(bar('Film day two'), 1, 0.5))
      await f.drag({ x: end.x - 3, y: end.y }, { x: end.x + 37, y: end.y })
      await f.wait(0.8)
      await f.say('Drag the dot to the task that comes next. It waits its turn.')
      await f.go(part(bar('Rough cut'), 0.6, 0.5))
      await f.drag(bar('Rough cut').locator('.dot'), part(bar('Color and sound'), 0.3, 0.5))
      await f.wait(1.1)
      await f.say('Tasks without a date wait below. Drag one up to a day.')
      await f.wait(0.3)
      await f.drag(part(f.app.locator('.loose[title="Titles"]'), 0.6, 0.5), { x: await day(23), y: (await f.point(bar('Color and sound'))).y + 20 })
      await f.wait(1.1)
      await f.say('Green is active, yellow is waiting, red is overdue, and gray is still to come.')
      await f.go(part(f.app.locator('.color-key'), 0.5, 2.2))
      await f.done()
    },
  },
  {
    name: 'Radial',
    async play(f) {
      const { app } = f
      const { view, slice, button } = parts(f)
      const hub = app.locator('.hub .disc')
      /** A little further out than the name of a slice, or further in. */
      const out = async (title: string, by: number) => {
        const [from, to] = [await f.point(hub), await f.point(slice(title))]
        return { x: from.x + (to.x - from.x) * by, y: from.y + (to.y - from.y) * by }
      }
      await f.say('Radial shows the whole list, from the center out.')
      await f.wait(0.2)
      await f.click(view('Radial'))
      await f.wait(1.2)
      await f.say('Click a slice to add something beside it or inside it.')
      await f.wait(0.2)
      await f.click(slice('Pick the music'))
      await f.wait(0.9)
      await f.click(app.locator('.arc-button[aria-label*="inside"]:not([inert])'))
      await f.wait(0.4)
      await f.type('Ask Nora for a demo')
      await f.wait(0.2)
      await f.press('Enter')
      await f.wait(0.9)
      await f.say('Drop one on the edge of another to put it inside, or on its side to put it beside.')
      await f.click(button('Close'))
      await f.wait(0.4)
      await f.drag(slice('Titles'), await out('Rough cut', 1.2))
      await f.wait(1.2)
      await f.say('Double-click one to put it in the middle.')
      await f.wait(0.2)
      await f.click(slice('Finish the script'), { count: 2 })
      await f.wait(1.2)
      await f.say('Double-click the middle to see the whole list again.')
      await f.wait(0.2)
      await f.click(hub, { count: 2 })
      await f.wait(1.2)
      await f.say('This button goes a level deeper, and back up.')
      await f.wait(0.2)
      await f.click(app.locator('.levels [aria-label="One level down"]'))
      await f.wait(1.5)
      await f.click(app.locator('.levels [aria-label="One level up"]'))
      await f.wait(1)
      await f.click(button('Close'))
      await f.wait(0.6)
    },
  },
  {
    name: 'Calendar',
    async play(f) {
      const { app } = f
      const { side, name } = parts(f)
      await f.say('Today shows what is due, from every list.')
      await f.wait(0.2)
      await f.click(side('Today'))
      await f.wait(1)
      await f.say('Right-click a task to jump to it in its list.')
      await f.wait(0.3)
      await f.click(part(name('Replace the lamp'), 0.3, 0.5), right)
      await f.wait(1.2)
      await f.say('Calendar shows all your lists together.')
      await f.wait(0.2)
      await f.click(side('Calendar'))
      await f.wait(1.2)
      await f.say('Drag over some days and type. The task goes to your Inbox.')
      await f.wait(0.3)
      await f.drag(part(app.locator('.day[data-date="2027-03-25"]'), 0.5, 0.5), part(app.locator('.day[data-date="2027-03-27"]'), 0.5, 0.5))
      await f.wait(0.2)
      await f.type('Visit grandma')
      await f.wait(0.25)
      await f.press('Enter')
      await f.wait(1.4)
    },
  },
  {
    name: 'Several',
    async play(f) {
      const { side, name, row } = parts(f)
      const add = { key: 'Meta' }
      await f.say('<kbd>⌘</kbd> click to pick several tasks.')
      await f.wait(0.2)
      await f.click(side('Home'))
      await f.wait(0.9)
      await f.click(part(name('Order seeds'), 0.5, 0.5), add)
      await f.wait(0.15)
      await f.click(part(name('Trim the hedge'), 0.5, 0.5), add)
      await f.wait(0.15)
      await f.click(part(name('Fix the kitchen tap'), 0.5, 0.5), add)
      await f.wait(0.8)
      await f.say('Drag them together, or use the bar below.')
      await f.wait(0.4)
      await f.drag(part(name('Fix the kitchen tap'), 0.5, 0.5), part(row('Paint the shelves'), 0.4, 0))
      await f.wait(1.2)
      await f.say('<kbd>⌘ Z</kbd> takes back your last change.')
      await f.wait(0.7)
      await f.press('Meta+z')
      await f.wait(1.5)
    },
  },
  {
    name: 'Search',
    async play(f) {
      const { app } = f
      const { side, menu } = parts(f)
      await f.say('<kbd>⌘ K</kbd> finds any task, even by its notes.')
      await f.go({ x: 150, y: 600 })
      await f.press('Meta+k')
      await f.wait(0.5)
      await f.type('dialogue')
      await f.wait(0.8)
      await f.press('Enter')
      await f.wait(1.3)
      await f.say('What you finish goes to Completed. What you delete goes to Trash.')
      await f.wait(0.2)
      await f.click(side('Completed'))
      await f.wait(1)
      await f.say('Settings has a light look, your shortcuts, backups, and this walkthrough.')
      await f.wait(0.2)
      await f.click(side('Settings'))
      await f.wait(0.8)
      await f.click(app.locator('.settings .options button', { hasText: 'Light' }))
      await f.wait(1.2)
      await f.click(app.locator('.settings .options button', { hasText: 'Dark' }))
      await f.wait(0.5)
      await f.go(menu('Walkthrough'))
      await f.wait(0.8)
      await f.card('That’s Fold', 'Everything stays on this Mac.')
      await f.done()
      await f.wait(1)
    },
  },
]
