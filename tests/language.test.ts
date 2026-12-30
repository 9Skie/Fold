import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { errors, words } from '../src/chinese'
import { fullDay, longDay, monthName, shortDay, shortRange, weekdays } from '../src/dates'
import { explain, languageOf, setLanguage, someTasks, tr } from '../src/language'
import { INBOX } from '../src/model'
import { blank, createList, createSection } from '../src/operations'
import { inLanguage } from '../src/queries'

afterEach(() => setLanguage('en'))

test('every text says the same in Chinese, with the same blanks to fill in', () => {
  const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
  // Names that stay as they are in any language.
  const names = /Fold\.json|\b(Fold|Markdown|Attachments|Windows|Ctrl|Esc|Shift|MB|shift|command|ctrl)\b|\{\w+\}/g
  for (const [english, chinese] of Object.entries({ ...words, ...errors })) {
    // What the system says is only recognised by a word or two. The rest of it is not shown.
    assert.deepEqual(blanks(chinese), english.endsWith('{rest}') ? [] : blanks(english), english)
    assert.match(chinese, /\p{Script=Han}/u, english)
    assert.doesNotMatch(chinese.replace(names, ''), /[a-z]/i, `English left in the Chinese for “${english}”`)
  }
})

/** The last argument of a call, from just after its opening bracket. */
function lastArgument(code: string, at: number) {
  let depth = 0
  for (let i = at; i < code.length; i++) {
    const c = code[i]
    if ('\'"`'.includes(c)) while (code[++i] !== c) i += Number(code[i] === '\\')
    else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c) && !depth--) return code.slice(at, i)
    else if (c === ',' && !depth && !/^\s*\)/.test(code.slice(i + 1))) at = i + 1
  }
  return ''
}
/** 'Missing ' + name + '.' and `Missing ${name}.` both read "Missing {}.". */
const read = (code: string) => Array.from(code.matchAll(/'((?:\\.|[^'\\])*)'|`((?:\\.|[^`\\])*)`|[^\s'`,+][^'`+]*/g), (part) =>
  part[1] ?? part[2]?.replace(/\$\{[^}]*\}/g, '{}') ?? '{}').join('').replace(/\\(.)/g, '$1')

test('whatever can go wrong is explained in Chinese too', () => {
  // Nobody sees this one. Every caller asks for a date first.
  const internal = ['Unscheduled tasks have no timeline span']
  const known = new Set([...Object.keys(errors).map((text) => text.replace(/\{\w+\}/g, '{}')), ...internal])
  const found = ['src', 'desktop'].flatMap((folder) => readdirSync(folder).filter((name) => /\.tsx?$/.test(name)).flatMap((name) => {
    const file = path.join(folder, name)
    const code = readFileSync(file, 'utf8')
    // `check` and `stop` throw what they are given. A warning is not thrown, but it ends up on the screen the same way.
    return [
      ...Array.from(code.matchAll(/\b(?:Error|check|stop)\(/g), (call) => read(lastArgument(code, call.index + call[0].length))),
      ...Array.from(code.matchAll(/\bwarning = ('.*')/g), (warning) => read(warning[1])),
    ].map((text) => ({ file, text }))
  })).filter(({ text }) => /[a-z]/i.test(text))
  assert.ok(found.length > 60, `only ${found.length} messages found in the code`)
  const missing = found.filter(({ text }) => !known.has(text)).map(({ file, text }) => `${file}: ${text}`)
  assert.ok(!missing.length, 'These have no Chinese in `errors` in src/chinese.ts:\n' + missing.join('\n'))
})

test('an error is explained in Chinese, however it arrives', () => {
  const remote = (message: string) => `Error invoking remote method 'library:preview': Error: ${message}`
  const invalid = (why: string) => errors['Invalid Fold library. {why}'].replace('{why}', why)
  const cases: [unknown, string, string][] = [
    [new Error('Backup not found.'), 'Backup not found.', errors['Backup not found.']],
    // With a name in it, even an awkward one.
    ['Couldn’t copy $&.png', 'Couldn’t copy $&.png', errors['Couldn’t copy {name}'].replace('{name}', () => '$&.png')],
    // From the other side of the app, with another one inside.
    [new Error(remote('Invalid Fold library. Check dates.')), 'Invalid Fold library. Check dates.', invalid(errors['Check dates.'])],
    // One that nobody has a translation for is better than nothing.
    [new Error(remote('The moon is in the way.')), 'The moon is in the way.', 'The moon is in the way.'],
    // Only the whole message counts, not a piece of it.
    ['Oh no. Backup not found. Really.', 'Oh no. Backup not found. Really.', 'Oh no. Backup not found. Really.'],
  ]
  for (const [error, english, chinese] of cases) {
    setLanguage('en')
    assert.equal(explain(error), english)
    setLanguage('zh')
    assert.equal(explain(error), chinese)
  }
})

test('so is what the system says about a file or the disk', () => {
  const broken = (text: string) => { try { JSON.parse(text) } catch (error) { return (error as Error).message } }
  setLanguage('zh')
  for (const message of [
    broken('{"version":1,'),
    broken('two\nlines'),
    'ENOSPC: no space left on device, write',
    'EACCES: permission denied, open \'Fold.json\'',
    // The same from the database that every change goes into.
    'database or disk is full',
    'attempt to write a readonly database',
    'unable to open database file',
    'disk I/O error',
    'database disk image is malformed',
    'file is not a database',
  ]) assert.match(explain(message), /\p{Script=Han}/u)
})

test('any Chinese system starts in Chinese, and every other one in English', () => {
  const languages = { 'zh-CN': 'zh', 'zh-Hans-CN': 'zh', 'zh-Hant-TW': 'zh', zh: 'zh', 'en-US': 'en', 'en-GB': 'en', fr: 'en', '': 'en' }
  for (const [system, language] of Object.entries(languages)) assert.equal(languageOf(system), language, system)
  assert.equal(languageOf(undefined), 'en')
})

test('numbers and names go into the text in either language', () => {
  assert.deepEqual([someTasks(1), someTasks(3), someTasks(1200)], ['1 task', '3 tasks', '1,200 tasks'])
  assert.equal(tr('Moved {tasks} to {place}', { tasks: someTasks(3), place: 'Lab' }), 'Moved 3 tasks to Lab')
  setLanguage('zh')
  assert.deepEqual([someTasks(1), someTasks(3), someTasks(1200)], ['1 个任务', '3 个任务', '1,200 个任务'])
  assert.equal(tr('Moved {tasks} to {place}', { tasks: someTasks(3), place: '实验室' }), words['Moved {tasks} to {place}'].replace('{tasks}', '3 个任务').replace('{place}', '实验室'))
  // What a person typed is never read as a blank or a pattern.
  assert.equal(tr('Delete {title}', { title: '{title} $1' }), words['Delete {title}'].replace('{title}', () => '{title} $1'))
})

const wednesday = '2027-03-10'

test('days are written the way each language writes them', () => {
  const days: [string, string, string][] = [
    ['2027-03-10', 'Today', '今天'],
    ['2027-03-11', 'Tomorrow', '明天'],
    ['2027-03-09', 'Yesterday', '昨天'],
    ['2027-03-14', 'Mar 14', '3月14日'],
    ['2026-12-31', 'Dec 31', '12月31日'],
    ['2028-03-10', 'Mar 10, 2028', '2028年3月10日'],
  ]
  for (const [date, english, chinese] of days) {
    setLanguage('en')
    assert.equal(shortDay(date, wednesday), english)
    setLanguage('zh')
    assert.equal(shortDay(date, wednesday), chinese)
  }
  setLanguage('en')
  assert.deepEqual([monthName(wednesday), longDay(wednesday), fullDay(wednesday)], ['March 2027', 'Wednesday, March 10', 'March 10, 2027'])
  assert.deepEqual(weekdays('short'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
  assert.deepEqual(weekdays('narrow'), ['M', 'T', 'W', 'T', 'F', 'S', 'S'])
  setLanguage('zh')
  assert.deepEqual([monthName(wednesday), longDay(wednesday), fullDay(wednesday)], ['2027年3月', '3月10日星期三', '2027年3月10日'])
  assert.deepEqual(weekdays('short'), ['周一', '周二', '周三', '周四', '周五', '周六', '周日'])
  assert.deepEqual(weekdays('narrow'), ['一', '二', '三', '四', '五', '六', '日'])
})

test('so are several days in a row, over the end of a month or a year', () => {
  const ranges: [from: string, to: string | null, today: string, english: string, chinese: string][] = [
    ['2027-03-10', '2027-03-14', wednesday, 'Mar 10 – 14', '3月10日 – 14日'],
    ['2027-03-30', '2027-04-02', wednesday, 'Mar 30 – Apr 2', '3月30日 – 4月2日'],
    ['2026-12-31', '2027-01-02', '2026-12-20', 'Dec 31 – Jan 2', '12月31日 – 1月2日'],
    ['2028-03-10', '2028-03-14', wednesday, 'Mar 10 – 14, 2028', '2028年3月10日 – 14日'],
    ['2028-03-30', '2028-04-02', wednesday, 'Mar 30 – Apr 2, 2028', '2028年3月30日 – 4月2日'],
    ['2028-12-31', '2029-01-02', wednesday, 'Dec 31, 2028 – Jan 2, 2029', '2028年12月31日 – 2029年1月2日'],
    // One day is not a range.
    ['2027-03-14', null, wednesday, 'Mar 14', '3月14日'],
    ['2027-03-11', '2027-03-11', wednesday, 'Tomorrow', '明天'],
  ]
  for (const [date, endDate, today, english, chinese] of ranges) {
    setLanguage('en')
    // The system puts thin spaces around the dash.
    assert.equal(shortRange({ date, endDate }, today).replace(/\s/g, ' '), english)
    setLanguage('zh')
    assert.equal(shortRange({ date, endDate }, today), chinese)
  }
  assert.equal(shortRange({ date: null, endDate: null }, wednesday), '')
})

test('the Inbox and the column every list starts with are only shown in Chinese', () => {
  const data = blank()
  const list = createList(data, '科学节', ['展厅'])
  // A second column that happens to be called the same, and a first one with a name of its own.
  createSection(data, list.id, 'Unsorted')
  const other = createList(data, '旅行')
  data.sections.find((s) => s.id === other.defaultSectionId)!.title = '以后再说'
  const saved = structuredClone(data)
  assert.equal(inLanguage(data), data, 'in English it is the library itself')

  setLanguage('zh')
  const shown = inLanguage(data)
  const titles = (d: typeof data) => [d.lists.map((l) => l.title), d.sections.map((s) => s.title)]
  assert.deepEqual(titles(shown), [['收集箱', '科学节', '旅行'], ['收集箱', '展厅', '未分组', 'Unsorted', '以后再说']])
  assert.equal(shown.tasks, data.tasks)
  assert.deepEqual(data, saved, 'the library keeps its own names')
  assert.equal(data.sections[0].id, INBOX)

  setLanguage('en')
  assert.equal(inLanguage(data), data)
})
