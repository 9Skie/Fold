import { errors, words } from './chinese'

export type Language = 'en' | 'zh'
/** The English is written where it is shown. Only what has a Chinese translation can be, so nothing is left out by accident. */
type Text = keyof typeof words
type Slots<T> = T extends `${string}{${infer Name}}${infer Rest}` ? Name | Slots<Rest> : never
type Values<T> = [Slots<T>] extends [never] ? [] : [Record<Slots<T>, string | number>]
/** A text with nothing to fill in. */
export type Label = { [T in Text]: [Slots<T>] extends [never] ? T : never }[Text]

let language: Language = 'en'
export const languageOf = (locale = ''): Language => (locale.startsWith('zh') ? 'zh' : 'en')
export const locale = () => (language === 'zh' ? 'zh-CN' : 'en-US')

/** What is on the screen already has to be drawn again after this. */
export function setLanguage(next: Language) {
  language = next === 'zh' ? 'zh' : 'en'
  if (typeof document !== 'undefined') document.documentElement.lang = locale()
}

const fill = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, name) => String(values[name]))

/** The same in the language of the moment. What is in braces gets filled in. */
export function tr<T extends Text>(text: T, ...[values]: Values<T>) {
  return fill(language === 'zh' ? words[text] : text, values)
}

/** "1 task", "3 tasks". */
export const someTasks = (n: number) => tr(n === 1 ? '1 task' : '{n} tasks', { n: n.toLocaleString() })

/** What went wrong, for the screen. The library and its files report it in English. */
export function explain(error: unknown): string {
  const message = String(error instanceof Error ? error.message : error).replace(/^Error invoking remote method .*?: Error: /, '')
  if (language === 'en') return message
  for (const [english, chinese] of Object.entries(errors)) {
    const pattern = english.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, '(?<$1>[^]*)')
    const found = new RegExp(`^${pattern}$`).exec(message)
    if (!found) continue
    return fill(chinese, Object.fromEntries(Object.entries(found.groups ?? {}).map(([name, value]) => [name, explain(value)])))
  }
  return message
}
