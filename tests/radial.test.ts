import test from 'node:test'
import assert from 'node:assert/strict'
import { createTask, reconcile, toggleCompletion } from '../src/operations'
import { RIM, TAU, aimAt, arcShape, atRest, deepest, depart, findNode, labelFor, layoutWheel, overview, pathTo, radialTree, vanish } from '../src/radialLayout'
import { example } from './example'

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ≠ ' + b)
const measure = (text: string, size: number) => text.length * size * 0.55
const start = () => {
  const { list, data } = example()
  return { list, data, columns: data.sections.filter((s) => s.listId === list.id) }
}

test('columns split evenly, priority changes a slice’s size but never its progress', () => {
  const { list, columns: [a, b] } = start()
  const tasks = [
    createTask(a.id, 'a', null, { priority: 0, progress: 75 }),
    createTask(a.id, 'b', null, { priority: 1, progress: 25 }),
    createTask(a.id, 'c', null, { priority: 2, progress: 100 }),
    createTask(a.id, 'd', null, { priority: 3 }),
    createTask(b.id, 'e', null, { progress: 20 }),
  ]
  const root = radialTree(list, [a, b], tasks)
  assert.equal(root.children[0].progress, 50)
  assert.equal(root.progress, 35)
  const { arcs } = layoutWheel(root)
  close(arcs.get(a.id)!.a1, Math.PI)
  close(arcs.get(b.id)!.a0, Math.PI)
  close(arcs.get(b.id)!.a1, TAU)
  tasks.slice(0, 4).forEach((t, i) => close(arcs.get(t.id)!.a1 - arcs.get(t.id)!.a0, (Math.PI * 2 ** i) / 15))
  tasks[0].priority = 3
  tasks[3].priority = 0
  assert.equal(radialTree(list, [a, b], tasks).progress, 35)
})

test('checked-off tasks leave the wheel and the average, while 100% stays', () => {
  const { list, columns } = start()
  const tasks = columns.map((c) => createTask(c.id, 'full', null, { progress: 100 }))
  tasks.push(createTask(columns[0].id, 'almost', null, { progress: 99 }))
  const root = radialTree(list, columns, tasks)
  assert.deepEqual(root.children[0].children.map((n) => n.title), ['full', 'almost'])
  assert.equal(root.children[0].progress, 99, 'never rounds up to 100')
  assert.equal(root.progress, 99)
  tasks[0].doneAt = new Date().toISOString()
  const after = radialTree(list, columns, tasks)
  assert.deepEqual(after.children[0].children.map((n) => n.title), ['almost'])
  assert.equal(after.children[0].progress, 99)
  tasks[1].progress = 25
  assert.equal(radialTree(list, columns, tasks).progress, 75)
})

test('subtasks sit outside their parent and share exactly its width', () => {
  const { list, data, columns } = start()
  const find = (title: string) => data.tasks.find((t) => t.title === title)!
  const root = radialTree(list, columns, data.tasks)
  const wheel = layoutWheel(root)
  const [book, math, algebra] = ['DIY', 'Math Review', 'Linear Algebra'].map((title) => wheel.arcs.get(find(title).id)!)
  close(math.r0, book.r1)
  close(math.a0, book.a0)
  close(algebra.a0, math.a0)
  close(algebra.a1 - algebra.a0, 0.8 * (math.a1 - math.a0))
  assert.deepEqual(pathTo(findNode(root, algebra.id)!).map((n) => n.title), ['Science Festival', 'Lab', 'DIY', 'Math Review', 'Linear Algebra'])
  toggleCompletion(data, math.id)
  reconcile(data)
  const after = radialTree(list, columns, data.tasks)
  assert.equal(findNode(after, math.id), null)
  assert.equal(findNode(after, find('DIY').id)!.children.length, 0)
  assert.equal(findNode(after, find('DIY').id)!.progress, 0)
})

test('an empty list is just the middle and one faint ring', () => {
  const { list, data, columns } = start()
  const gone = createTask(columns[0].id, 'no longer here')
  gone.deletedAt = new Date().toISOString()
  const root = radialTree(list, [], [gone, createTask('inbox', 'elsewhere'), ...data.tasks])
  assert.equal(root.progress, 0)
  const wheel = layoutWheel(root)
  assert.equal(wheel.arcs.size, 0)
  assert.deepEqual([wheel.edges.length, wheel.edges.at(-1)], [2, 1])
})

test('a very deep branch keeps readable rings and can be entered all the way down', () => {
  const { list, columns: [column] } = start()
  const tasks = [createTask(column.id, '0')]
  for (let i = 1; i < 500; i++) tasks.push(createTask(column.id, String(i), tasks[i - 1].id))
  const root = radialTree(list, [column], tasks)
  const wheel = layoutWheel(root)
  // Three rings, and a thin one that says there is more.
  assert.equal(wheel.arcs.size, 4)
  for (const arc of wheel.arcs.values()) {
    close(arc.a1 - arc.a0, TAU)
    assert.ok((arc.r1 - arc.r0) * 340 > (arc.r0 > 1 ? 5 : 40))
    assert.doesNotMatch(arcShape(arc, 340).path, /NaN|Infinity/)
  }
  // The selected one can always be seen, on that same thin ring. Also when it is further in than the wheel.
  const kept = layoutWheel(root, 0, tasks[400].id)
  assert.equal(kept.arcs.size, 5)
  assert.equal(kept.away.has(tasks[400].id), false)
  assert.equal(kept.arcs.get(tasks[400].id)!.r0, kept.arcs.get(tasks[2].id)!.r0)
  assert.deepEqual(aimAt(kept, 0, 345, 340), { id: tasks[1].id, side: 0, way: 1, part: tasks[2].id })
  const passed = layoutWheel(root, 300, tasks[4].id).arcs
  assert.equal(passed.size, 6)
  assert.deepEqual([passed.get(tasks[4].id)!.r0, passed.get(tasks[4].id)!.r1], [passed.get(tasks[298].id)!.r0, passed.get(tasks[298].id)!.r1])
  // There it lies on top of what else is there, and that is what you point at.
  for (const [level, open] of [[0, 400], [300, 4]]) {
    const wheel = layoutWheel(root, level, tasks[open].id)
    assert.equal([...wheel.arcs.keys()].at(-1), tasks[open].id)
    if (level) assert.equal(aimAt(wheel, 0, wheel.hub * 340 + 5, 340)!.id, tasks[open].id)
  }
  const deep = findNode(root, tasks[498].id)!
  assert.deepEqual([...layoutWheel(deep).arcs.keys()], [tasks[499].id])
  assert.equal(layoutWheel(findNode(root, tasks[499].id)!).arcs.size, 0, 'also with nothing in it')
})

test('the wheel moves whole levels: always three full rings, with a thin one for the level above and the level below', () => {
  const { list, data, columns } = start()
  const calculus = data.tasks.find((t) => t.title === 'Calculus')!
  // Everything has a priority, so everything could have its color.
  const tasks = [...data.tasks, createTask(calculus.sectionId, 'Integrals', calculus.id)].map((t) => ({ ...t, priority: 3 as const }))
  const root = radialTree(list, columns, tasks)
  const everything = columns.length + tasks.length
  const levelOf = (id: string) => pathTo(findNode(root, id)!).length - 2
  const [home] = [layoutWheel(root)]
  assert.equal(deepest(root), 2)
  for (const level of [0, 1, 2]) {
    const wheel = layoutWheel(root, level)
    assert.equal(wheel.top, level)
    assert.equal(wheel.hub, home.hub, 'the middle keeps its size')
    assert.equal(wheel.arcs.size + wheel.away.size, everything)
    const rings = new Map<number, number[]>()
    for (const [id, arc] of wheel.arcs) {
      assert.equal(arc.ring, levelOf(id) - level, arc.title)
      rings.set(arc.ring, [arc.r0, arc.r1])
      assert.equal(arc.rim, arc.kind === 'task' && arc.ring >= 0 && arc.ring < 3 ? 1 : 0, 'no color on a thin ring')
      // Everything only slides in or out. It never turns.
      const was = home.arcs.get(id) ?? home.away.get(id)!
      close(arc.a0, was.a0)
      close(arc.a1, was.a1)
    }
    // From the middle to the edge without a gap, and what is above and below on a thin one.
    assert.deepEqual([...rings.keys()].sort((a, b) => a - b), [...(level ? [-1] : []), 0, 1, 2, ...(level < 2 ? [3] : [])])
    const inside = [...rings].filter(([ring]) => ring < 3).sort(([a], [b]) => a - b).map(([, r]) => r)
    assert.equal(inside[0][0], wheel.hub)
    inside.slice(1).forEach(([r0], i) => close(r0, inside[i][1]))
    assert.equal(inside.at(-1)![1], 1)
    for (const [ring, [r0, r1]] of rings) assert.equal(r1 - r0 < 0.05, ring < 0 || ring > 2, `ring ${ring}`)
    // The rest is closed into the middle, or past the edge.
    for (const [id, arc] of wheel.away) {
      assert.equal(arc.r0, arc.r1)
      assert.ok(levelOf(id) < level ? arc.r0 === wheel.hub : arc.r0 > 1, arc.title)
    }
  }
  assert.deepEqual([layoutWheel(root, -3).top, layoutWheel(root, 9).top], [0, 2], 'never further than there are levels')
  // With three levels or less there is nowhere to go, and fewer rings have more room each.
  const [cs, small] = ['Lab', 'Robot build'].map((title) => findNode(root, (columns.find((c) => c.title === title) ?? data.tasks.find((t) => t.title === title))!.id)!)
  assert.deepEqual([deepest(cs), deepest(small)], [1, 0])
  assert.deepEqual([layoutWheel(small, 1).top, layoutWheel(small).edges.length], [0, 2])
  assert.ok(layoutWheel(small).hub > layoutWheel(cs).hub)
})

test('the small map has the whole project, all the way out', () => {
  const { list, data, columns } = start()
  const map = overview(radialTree(list, columns, data.tasks))
  assert.equal(map.arcs.size, columns.length + data.tasks.length)
  assert.equal(Math.max(...[...map.arcs.values()].map((a) => a.r1)), 1)
  for (const arc of map.arcs.values()) assert.match(arcShape(arc, 42, { gap: 0.5, round: 0.7 }).path, /^M[^NI]*Z$/)
})

test('hundreds of thin slices all stay visible, true to size, and simply go without a label', () => {
  const { list, columns: [column] } = start()
  const tasks = Array.from({ length: 500 }, (_, i) => createTask(column.id, 'leaf ' + i))
  const { arcs } = layoutWheel(radialTree(list, [column], tasks))
  for (const t of tasks) {
    const arc = arcs.get(t.id)!
    close(arc.a1 - arc.a0, TAU / 500)
    const { path } = arcShape(arc, 340)
    assert.match(path, /^M/)
    assert.doesNotMatch(path, /NaN|Infinity/)
    assert.equal(labelFor(t.title, arc, 340, measure), null)
  }
})

test('every name points at the middle, stays inside its slice, and is never upside down', () => {
  const { list, data, columns } = start()
  const root = radialTree(list, columns, data.tasks)
  let shown = 0
  for (const radius of [110, 240, 340, 520]) {
    const inside = ['Lab', 'DIY', 'Robot build'].map((title) => findNode(root, (columns.find((c) => c.title === title) ?? data.tasks.find((t) => t.title === title))!.id)!)
    for (const wheel of [layoutWheel(root), layoutWheel(root, 1), ...inside.map((node) => layoutWheel(node))]) {
      for (const arc of wheel.arcs.values()) {
        const label = arc.ring >= 0 && arc.r0 < 1 && labelFor(arc.title, arc, radius, measure)
        if (!label) continue
        shown++
        const mid = (arc.a0 + arc.a1) / 2
        assert.equal(label.tilt, mid > Math.PI ? 90 : -90, arc.title)
        const long = Math.max(...label.lines.map((l) => measure(l, label.size))) / 2
        const high = (((label.lines.length - 1) * 1.25 + 0.9) * label.size) / 2
        for (const out of [label.r * radius - long, label.r * radius + long]) {
          assert.ok(Math.hypot(out, high) <= arc.r1 * radius && out >= arc.r0 * radius, `${arc.title} leaves its ring`)
          assert.ok(Math.atan2(high, out) <= (arc.a1 - arc.a0) / 2, `${arc.title} is on its neighbor`)
        }
      }
    }
  }
  assert.ok(shown > 150, shown + ' names')
  // At a normal size there is room for all of these.
  const wheel = layoutWheel(root)
  for (const title of ['Hall', 'Welcome ceremony', 'Budget and supplies', 'Prototype a paper bridge for the demo day']) {
    const arc = [...wheel.arcs.values()].find((a) => a.title === title)!
    assert.equal(labelFor(title, arc, 340, measure)!.lines.join(' '), title)
  }
})

test('a name takes more lines, then smaller letters, then splits a long word, and only then loses its end', () => {
  // A wide slice of the second ring, with room for about 13 letters in a line.
  const wide = { id: '', title: '', kind: 'task', a0: 0.4, a1: 1.6, r0: 0.42, r1: 0.73, ring: 1, progress: 0, priority: 0, rim: 0 } as const
  const thin = { ...wide, a1: 0.5 }
  const name = (title: string, arc: Parameters<typeof labelFor>[1] = wide) => labelFor(title, arc, 340, measure)!
  assert.deepEqual([name('Short').lines, name('Short').size], [['Short'], 12.5])
  assert.deepEqual([name('Several shorter words').lines.length, name('Several shorter words').size], [2, 12.5])
  assert.deepEqual([name('Extraordinaries').lines.length, name('Extraordinaries').size], [1, 11])
  assert.deepEqual([name('Incomprehensibilities').lines, name('Incomprehensibilities').size], [['Incomprehen-', 'sibilities'], 12.5])
  // Chinese has no spaces, and needs no hyphen.
  const chinese = '学习强化学习的基础知识和实际应用方法'
  assert.deepEqual([name(chinese).lines.join(''), name(chinese).lines.length], [chinese, 2])
  const long = name('One name that goes on and on '.repeat(9))
  assert.ok(long.lines.length === 5 && long.lines.at(-1)!.endsWith('…'))
  // With room for one line, a long word is cut but never split as well.
  assert.deepEqual(name('Incomprehensibilities', thin).lines, ['Incomprehensibi…'])
  assert.deepEqual(name('Notes on the incomprehensible', thin).lines, ['Notes on the…'])
})

test('a column says how far along it is below its name, unless that would cost the name', () => {
  const { list, data, columns } = start()
  const { arcs } = layoutWheel(radialTree(list, columns, data.tasks))
  for (const arc of arcs.values()) assert.equal(!!arc.share, arc.kind === 'column' && arc.id !== list.defaultSectionId)
  assert.equal(arcs.get(list.defaultSectionId!)!.unsorted, true)
  assert.equal(arcs.get(data.tasks.find((t) => t.title === 'Trailer')!.id)!.unsorted, true)
  const column = arcs.get(columns[0].id)!
  assert.equal(labelFor('Hall', column, 340, measure)!.share, true)
  // With room for just one line, that is the name.
  const thin = labelFor('Hall', { ...column, a1: column.a0 + 0.16 }, 340, measure)!
  assert.deepEqual([thin.lines, thin.share], [['Hall'], false])
  // Nothing in it, nothing to say.
  assert.equal(radialTree(list, columns, []).children[0].share, false)
})

test('however little room there is, a long word is split as rarely as possible and never leaves a letter alone', () => {
  const ring = (wide: number) => ({ id: '', title: '', kind: 'task', a0: 0.4, a1: 2.4, r0: 0.6, r1: 0.6 + wide / 340, ring: 1, progress: 0, priority: 0, rim: 0 }) as const
  for (const title of ['Second part', 'whatever', 'Untitled', 'whatsoever', 'I love everything here', 'Incomprehensibilities']) {
    let before = Infinity
    let splits = 0
    for (let wide = 34; wide < 180; wide++) {
      const lines = labelFor(title, ring(wide), 340, measure)?.lines
      if (!lines || lines.at(-1)!.endsWith('…')) continue
      const pieces = lines.filter((line) => line.endsWith('-')).length
      splits += pieces
      lines.forEach((line, i) => {
        if (line.endsWith('-')) assert.ok(line.length > 2 && lines[i + 1].length > 2, `${lines.join(' ')} in ${wide}`)
      })
      assert.ok(pieces <= before, `${lines.join(' ')} in ${wide}`)
      before = pieces
    }
    assert.ok(splits > 0, title)
    assert.equal(before, 0, title)
  }
  // One Chinese character to a line would read across the slice.
  for (const title of ['结局', '第二幕', '写完剧本', '看看有哪些电影节']) for (let wide = 18; wide < 180; wide++) {
    const lines = labelFor(title, ring(wide), 340, measure)?.lines ?? []
    const last = lines.length > 1 && title.length === 3 ? 1 : 2
    lines.forEach((line, i) => assert.ok(line.length >= (i === lines.length - 1 ? last : 2), `${lines.join(' ')} in ${wide}`))
    // Three stay together if they fit a little smaller.
    if (title.length === 3 && wide > measure(title, 11) + 8) assert.deepEqual(lines, [title], `in ${wide}`)
    if (wide === 179) assert.deepEqual(lines, [title])
  }
  // Where Chinese meets a Latin word they can part without a hyphen, and the word stays whole.
  for (const [title, longest] of [['更新README', 'README'], ['Q1目标', 'Q1'], ['申请iOS证书', 'iOS'], ['整理Markdown笔记（初稿）', 'Markdown']]) {
    for (let wide = Math.ceil(measure(longest, 11)) + 9; wide < 180; wide++) {
      const { lines } = labelFor(title, ring(wide), 340, measure)!
      assert.equal(lines.join(''), title, `in ${wide}`)
      assert.ok(lines.some((line) => line.includes(longest)), `${lines.join(' ')} in ${wide}`)
      assert.ok(lines.every((line) => line.length > 1 && !/^）|（$/.test(line)), `${lines.join(' ')} in ${wide}`)
    }
  }
})

test('a name keeps off the colored rim', () => {
  const { list, columns: [column] } = start()
  for (const priority of [0, 3] as const) {
    const task = createTask(column.id, 'Something with quite a long name, so that it has to be cut off', null, { priority })
    // Thin ones, so the name runs out toward the rim.
    const peers = Array.from({ length: 30 }, (_, i) => createTask(column.id, 'peer ' + i, null, { priority }))
    const look = atRest(layoutWheel(radialTree(list, [column], [task, ...peers])), 340, measure).slices.get(task.id)!
    assert.equal(look.rim, priority ? 1 : 0)
    const end = look.label!.r * 340 + measure(look.label!.lines[0], look.label!.size) / 2
    assert.ok(end <= look.r1 * 340 - (priority ? RIM : 0) - 8, `${end} of ${look.r1 * 340}`)
  }
})

test('a new slice opens beside its neighbor, and zooming sweeps a branch around the circle', () => {
  const { list, data, columns } = start()
  const before = layoutWheel(radialTree(list, columns, data.tasks))
  const colors = data.tasks.findIndex((t) => t.title === 'Colors')
  const added = createTask(data.tasks[colors].sectionId, 'Warm')
  const after = layoutWheel(radialTree(list, columns, data.tasks.toSpliced(colors + 1, 0, added)))
  assert.ok(after.arcs.get(data.tasks[colors].id)!.a1 < before.arcs.get(data.tasks[colors].id)!.a1, 'its neighbors make room')
  const from = vanish(after.arcs.get(added.id)!, after, before)
  close(from.a0, before.arcs.get(data.tasks[colors].id)!.a1)
  close(from.a1, from.a0)

  const cs = columns.find((c) => c.title === 'Lab')!
  const inside = layoutWheel(findNode(before.root, cs.id)!)
  const opened = vanish(before.arcs.get(cs.id)!, before, inside)
  close(opened.a1 - opened.a0, TAU)
  close(opened.r1, inside.hub)
  const life = vanish(before.arcs.get(columns[0].id)!, before, inside)
  close(life.a0, life.a1)

  // Further in, everything around the new middle closes into it, and never spreads over the wheel.
  const math = findNode(before.root, data.tasks.find((t) => t.title === 'Math Review')!.id)!
  const deep = layoutWheel(math)
  for (const node of pathTo(math).slice(1, -1)) {
    const gone = vanish(before.arcs.get(node.id)!, before, deep)
    assert.deepEqual([gone.r0, gone.r1], [deep.hub, deep.hub], node.title)
  }
})

test('from very deep back to everything, the branch it was in closes to its place', () => {
  const { list, data, columns } = start()
  const calculus = data.tasks.find((t) => t.title === 'Calculus')!
  const integrals = createTask(calculus.sectionId, 'Integrals', calculus.id)
  const parts = createTask(calculus.sectionId, 'By parts', integrals.id)
  const tree = radialTree(list, columns, [...data.tasks, integrals, parts])
  const deep = layoutWheel(findNode(tree, integrals.id)!)
  const home = layoutWheel(tree)
  assert.equal(home.arcs.has(integrals.id), false, 'too deep to be on the whole wheel')
  // What was around the middle goes to the edge of the closest one that is there.
  const near = home.arcs.get(calculus.id)!
  const gone = vanish(deep.arcs.get(parts.id)!, deep, home)
  for (const [a, b] of [[gone.a0, near.a0], [gone.a1, near.a1], [gone.r0, near.r1], [gone.r1, near.r1]]) close(a, b)
})

test('a level closes into the middle or past the edge, and comes back from there', () => {
  const { list, data, columns } = start()
  const calculus = data.tasks.find((t) => t.title === 'Calculus')!
  const integrals = createTask(calculus.sectionId, 'Integrals', calculus.id)
  const root = radialTree(list, columns, [...data.tasks, integrals])
  const wheels = [0, 1, 2].map((level) => layoutWheel(root, level))
  for (const [home, other] of [[wheels[1], wheels[2]], [wheels[1], wheels[0]]]) {
    const gone = [...home.arcs.values()].filter((arc) => !other.arcs.has(arc.id))
    assert.ok(gone.length)
    for (const arc of gone) {
      const to = vanish(arc, home, other)
      assert.equal(to.r0, to.r1, arc.title)
      assert.ok(other.top > home.top ? to.r0 === other.hub : to.r0 > 1, arc.title)
      close(to.a0, arc.a0)
      close(to.a1, arc.a1)
    }
  }
  // A thin ring shows no progress and no names, only that there is something. What it says when you point at it is still true.
  const rest = atRest(wheels[1], 340, measure)
  for (const look of rest.slices.values()) if (look.ring < 0 || look.r0 > 1) assert.deepEqual([look.progress, look.label], [0, null], look.title)
  const life = columns.find((c) => c.title === 'Hall')!.id
  assert.ok(wheels[1].arcs.get(life)!.progress > 0)
  assert.ok(atRest(wheels[0], 340, measure).slices.get(life)!.progress > 0)
})

test('on a thin ring a held task goes inside what that belongs to, and the wheel can go there', () => {
  const { list, data, columns } = start()
  const root = radialTree(list, columns, data.tasks)
  const id = (title: string) => (data.tasks.find((t) => t.title === title) ?? columns.find((c) => c.title === title))!.id
  const radius = 340
  const wheels = [0, 1].map((level) => layoutWheel(root, level))
  /** On that slice, or `off` pixels past its outer end. */
  const at = (level: number, title: string, off?: number) => {
    const { a0, a1, r0, r1 } = wheels[level].arcs.get(id(title))!
    const [a, r] = [(a0 + a1) / 2, off === undefined ? ((r0 + r1) / 2) * radius : r1 * radius + off]
    return aimAt(wheels[level], r * Math.sin(a), -r * Math.cos(a), radius)
  }
  // On the outer one, and a little past it.
  for (const off of [undefined, 0, 12]) assert.deepEqual(at(0, 'Linear Algebra', off), { id: id('Math Review'), side: 0, way: 1, part: id('Linear Algebra') }, String(off))
  assert.equal(at(0, 'Linear Algebra', 40), null, 'too far out')
  // The end of the last ring is still only a way in. So is the empty space outside of something that has nothing deeper.
  assert.deepEqual(at(0, 'Math Review', -4), { id: id('Math Review'), side: 0 })
  assert.deepEqual(at(0, 'Opening speech', 8), { id: id('Opening speech'), side: 0 })
  // Around the middle it is what is shrunk there. The whole middle counts as well.
  assert.deepEqual(at(1, 'Lab'), { id: id('Lab'), side: 0, way: -1, part: id('Lab') })
  assert.deepEqual(aimAt(wheels[1], 10, 20, radius), { id: list.id, side: 0, way: -1 })
  assert.equal(at(1, 'Linear Algebra', 8)!.way, undefined, 'this is as deep as it goes')
})

test('a held task goes inside what is under it, or next to it near its sides', () => {
  const { list, data, columns } = start()
  const wheel = layoutWheel(radialTree(list, columns, data.tasks))
  const id = (title: string) => (data.tasks.find((t) => t.title === title) ?? columns.find((c) => c.title === title))!.id
  const radius = 340
  /** `turn` goes from one side of the slice to the other, `out` from its inner to its outer edge and beyond. */
  const at = (title: string, turn: number, out: number) => {
    const { a0, a1, r0, r1 } = wheel.arcs.get(id(title))!
    const [a, r] = [a0 + (a1 - a0) * turn, (r0 + (r1 - r0) * out) * radius]
    return aimAt(wheel, r * Math.sin(a), -r * Math.cos(a), radius)
  }
  assert.deepEqual(aimAt(wheel, 0, 0, radius), { id: list.id, side: 0 })
  for (const title of ['Trailer', 'Opening speech']) {
    assert.deepEqual(at(title, 0.5, 0.5), { id: id(title), side: 0 }, title)
    assert.deepEqual(at(title, 0.02, 0.5), { id: id(title), side: -1 }, title)
    assert.deepEqual(at(title, 0.98, 0.5), { id: id(title), side: 1 }, title)
  }
  // A narrow one has no room for that. Most of it takes things in, all the way across, and its inner end is for beside.
  for (const title of ['Math Review', 'Orbit', 'Gearboxes']) {
    for (const turn of [0.02, 0.5, 0.98]) assert.deepEqual(at(title, turn, 0.6), { id: id(title), side: 0 }, title)
    assert.deepEqual(at(title, 0.3, 0.2), { id: id(title), side: -1 }, title)
    assert.deepEqual(at(title, 0.7, 0.2), { id: id(title), side: 1 }, title)
  }
  // Two that are next to each other mean the same place, from both sides of the line between them.
  assert.equal(at('Values', 0.99, 0.5)!.id, id('Values'))
  assert.equal(at('Values', 1.01, 0.5)!.id, id('Colors'))
  // A wide one is easy to hit in its middle, and there is always one.
  assert.equal(at('Trailer', 0.2, 0.5)!.side, 0)
  // Outside of one with nothing in it there is only the way in, all the way across.
  for (const turn of [0.02, 0.5, 0.98]) assert.deepEqual(at('Trailer', turn, 1.5), { id: id('Trailer'), side: 0 })
  assert.equal(at('Trailer', 0.5, 4), null, 'too far out')
  // A column that is empty, and a middle with nothing around it.
  const empty = layoutWheel(radialTree(list, columns, data.tasks.filter((t) => t.sectionId !== id('Video'))))
  const video = empty.arcs.get(id('Video'))!
  const mid = (video.a0 + video.a1) / 2
  assert.deepEqual(aimAt(empty, 300 * Math.sin(mid), -300 * Math.cos(mid), radius), { id: id('Video'), side: 0 })
  const alone = layoutWheel(findNode(wheel.root, id('Colors'))!)
  assert.deepEqual(aimAt(alone, 200, 40, radius), { id: id('Colors'), side: 0 })
})

test('lookup stays within the zoomed branch even for ten thousand nested tasks', () => {
  const { list, columns: [column] } = start()
  const tasks = [createTask(column.id, 'Root')]
  for (let i = 1; i < 10000; i++) tasks.push(createTask(column.id, String(i), tasks[i - 1].id))
  const tree = radialTree(list, [column], tasks.reverse())
  const leaf = findNode(tree, tasks[0].id)!
  const zoom = findNode(tree, tasks[10].id)!
  assert.equal(pathTo(leaf).length, 10002)
  assert.equal(findNode(zoom, tasks[11].id), null)
  assert.equal(findNode(zoom, leaf.id), leaf)
  assert.equal(overview(tree).arcs.size, 8)
  const last = layoutWheel(tree, deepest(tree))
  assert.equal(last.arcs.get(leaf.id)?.ring, 2)
  assert.equal(last.arcs.size, 4)
})

test('a group leaving together closes into the surviving gap on either side', () => {
  const { list, columns: [column] } = start()
  const tasks = Array.from({ length: 100 }, (_, i) => createTask(column.id, String(i)))
  const before = atRest(layoutWheel(radialTree(list, [column], tasks)), 340, measure)
  const after = atRest(layoutWheel(radialTree(list, [column], [tasks[50]])), 340, measure)
  const [, end] = depart(before, after, false)
  for (let i = 0; i < tasks.length; i++) {
    if (i === 50) continue
    const arc = end.slices.get(tasks[i].id)!
    close(arc.a0, arc.a1)
    close(arc.a0, i < 50 ? 0 : TAU)
  }
})
