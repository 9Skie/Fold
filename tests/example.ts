import { addDays, dateKey } from '../src/model'
import { blank, createList, createTask, reconcile } from '../src/operations'
import type { Patch } from '../src/api'

/** Fictional exhibits for tests and screenshots. All dates are relative to the test day. */
export function example(today = dateKey()) {
  const data = blank()
  const list = createList(data, 'Science Festival', ['Hall', 'Lab', 'Art'])
  const [, hall, lab, art, video] = data.sections
  // Keep the four-column reference layout with a renamed receiving column.
  video.title = 'Video'
  function item(column: { id: string }, title: string, patch?: Patch, parentId?: string) {
    const t = createTask(column.id, title, parentId, patch)
    data.tasks.push(t)
    return t.id
  }
  const d = (n: number) => addDays(today, n)
  const ceremony = item(hall, 'Welcome ceremony')
  item(
    hall,
    'Opening speech',
    {
      progress: 25,
      date: d(-2),
      endDate: d(1),
      body: '## Speaker notes\n\nWelcome the school groups and introduce the volunteers.',
    },
    ceremony,
  )
  item(hall, 'Exhibition map')
  item(hall, 'Festival badges')
  item(hall, 'Budget and supplies')
  const exhibit = item(lab, 'DIY', {
    body: '## DIY exhibit\n\n[Exhibit guide](https://example.org/guide)\n\nLabel each station and test the models with a volunteer.',
  })
  const math = item(lab, 'Math Review', {}, exhibit)
  const algebra = item(
    lab,
    'Linear Algebra',
    {
      date: d(-3),
      endDate: d(0),
      progress: 70,
      priority: 3,
      body: '## Matrix multiplication\n\nHow does $Ax$ change the basis vectors? Sketch a rotation, then a projection.\n\n- Work through a numerical example\n- Check the dimensions at every step',
    },
    math,
  )
  const calculus = item(lab, 'Calculus', { date: d(-1), endDate: d(2), progress: 35 }, math)
  const probability = item(
    lab,
    'Probability & Stats',
    { date: d(3), endDate: d(5), dependsOn: [calculus] },
    math,
  )
  item(lab, 'Prototype a paper bridge for the demo day', {
    date: d(6),
    endDate: d(9),
    dependsOn: [algebra, probability],
    priority: 2,
  })
  item(lab, 'Design a moon calendar', { progress: 40 })
  item(lab, 'Kite test')
  item(lab, 'Assemble a wave machine')
  item(lab, 'Sundial')
  item(lab, 'Orbit')
  item(lab, 'Balloon rocket')
  item(lab, 'Optical illusion')
  const robot = item(lab, 'Robot build')
  item(lab, 'Wheel mounts', { progress: 15 }, robot)
  item(lab, 'Gearboxes', {}, robot)
  item(lab, 'Motor wiring', {}, robot)
  item(lab, 'Distance sensors', {}, robot)
  item(lab, 'Test drive', {}, robot)
  const perspective = item(art, 'Perspective', { progress: 60, date: d(-2), endDate: d(-1) })
  item(art, 'Anatomy', { date: d(1), endDate: d(4), dependsOn: [perspective] })
  item(art, 'Values', { progress: 45, priority: 1 })
  item(art, 'Colors')
  item(art, 'Composition')
  item(art, 'Environment')
  item(art, '3D Assist')
  item(video, 'Trailer', { date: d(5) })
  item(video, 'Closing montage')
  reconcile(data)
  return { data, list }
}
