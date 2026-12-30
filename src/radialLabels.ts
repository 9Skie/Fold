import type { Arc } from './radialLayout'

export interface Label {
  lines: string[]
  /** Degrees on top of the slice's own angle, so it's never upside down. None in the middle, where the name is level. */
  tilt: number | null
  /** Distance from the middle, as a fraction. */
  r: number
  size: number
  /** Columns and the middle are bolder. */
  strong: boolean
  /** There is room for its progress on a line of its own below. */
  share?: boolean
}
export type Measure = (text: string, size: number, strong: boolean) => number
type Width = (text: string) => number

/** Any Chinese character can end a line, together with its punctuation. A Latin word or a number inside stays whole. */
const pieces = /[\p{Ps}\p{Pi}]*\p{Lo}[^\p{L}\p{N}\p{Ps}\p{Pi}]*|\P{Lo}+?(?=[\p{Ps}\p{Pi}]*\p{Lo}|$)/gu
const lettersIn = (parts: string[]) => Array.from(parts.join('')).length

/** The most letters of it that fit, at least one. */
function fitting(letters: string[], room: number, width: Width, end: string) {
  let lo = 1
  let hi = letters.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (width(letters.slice(0, mid).join('').trimEnd() + end) <= room) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Where a word with room for `most` letters gets its hyphen: before a consonant and a vowel if it can, as in "Eigen-values". */
function hyphen(letters: string[], most: number) {
  for (let i = most; i > 2; i--) if (/^[b-dfgj-np-tv-xz][aeiouy]/i.test(letters.slice(i, i + 2).join(''))) return i
  return most
}

/**
 * Lines no wider than `room`. A word that is wider by itself stays whole, unless it may be `split` with a hyphen.
 * Chinese has no spaces, so it simply goes on in the next line.
 */
function wrap(text: string, room: number, width: Width, split: boolean, count: number) {
  const lines: string[] = []
  let line = ''
  for (let word of text.trim().split(/\s+/)) {
    if (line && width(line + ' ' + word) <= room) {
      line += ' ' + word
      continue
    }
    // One extra line proves it does not fit. Do not wrap the rest of a long pasted title.
    if (line) {
      lines.push(line)
      if (lines.length >= count) return [...lines, word]
    }
    while (width(word) > room) {
      // Never one character alone, or they would read across the slice. Three stay together unless they have to part.
      const cased = /[\p{Lu}\p{Ll}]/u.test(word)
      let parts: string[] = word.match(pieces)!
      if (parts.length < 2 && !cased) parts = Array.from(word)
      // After the last line the rest is cut off anyway.
      const least = lines.length + 1 === count ? 0 : lettersIn(parts) > 3 ? 2 : split ? 1 : 3
      let at = fitting(parts, room, width, '')
      while (at && lettersIn(parts.slice(at)) < least) at--
      let first = parts.slice(0, at).join('')
      if (lettersIn([first]) < 2 || width(first) > room) {
        if (!split || !cased) break
        // Never only a letter or two in the last line, and never one alone before that.
        parts = Array.from(word)
        const most = Math.min(fitting(parts, room, width, '-'), parts.length - 3)
        if (most < 2) break
        at = hyphen(parts, most)
        first = parts.slice(0, at).join('') + '-'
      }
      lines.push(first)
      if (lines.length >= count) return [...lines, word]
      word = parts.slice(at).join('')
    }
    line = word
  }
  return [...lines, line]
}

/** The name in full, on at most `count` lines, if it fits. */
function whole(text: string, room: number, width: Width, count: number, split: boolean) {
  const lines = wrap(text, room, width, split, count)
  return lines.length <= count && lines.every((l) => width(l) <= room) ? lines : null
}

/** As much of it as fits on that many lines, ending in dots. */
function shorten(text: string, room: number, width: Width, count: number) {
  const lines = wrap(text, room, width, false, count)
  const wide = lines.findIndex((l) => width(l) > room)
  const last = Math.min(wide < 0 ? lines.length - 1 : wide, count - 1)
  const letters = Array.from(lines[last])
  const end = width(lines[last] + '…') <= room ? letters.length : fitting(letters, room, width, '…')
  return [...lines.slice(0, last), letters.slice(0, end).join('').trimEnd() + '…']
}

/** Every name runs along the radius, so it always points at the middle. */
export function labelFor(title: string, a: Arc, radius: number, measure: Measure): Label | null {
  const strong = a.kind === 'column'
  const span = a.a1 - a.a0
  const sizes = strong ? [13.5, 12.5, 11.5] : [12.5, 11.75, 11]
  // Most slices of a long list are thinner than a line of text. Nothing to try.
  if (span * a.r1 * radius < sizes[0] * 1.15) return null
  const half = Math.min(span, 2.6) / 2
  /** The stretch of the radius where this many lines have room beside each other, this far from both ends of the slice. */
  const stretch = (size: number, count: number, pad: number) => {
    const across = (((count - 1) * 1.25 + 1.15) * size) / 2
    return [Math.max(a.r0 * radius + pad, across / Math.tan(half)), Math.sqrt(Math.max(0, (a.r1 * radius - pad) ** 2 - across ** 2))]
  }
  const label = (lines: string[], size: number, [from, to]: number[], share = false): Label => {
    const long = Math.max(share ? measure('100%', size, strong) : 0, ...lines.map((l) => measure(l, size, strong)))
    // In the middle of its ring, or further out where the slice is wide enough.
    const r = Math.max(from + long / 2, Math.min(to - long / 2, (a.r0 + a.r1) * radius / 2))
    return { lines, tilt: (a.a0 + a.a1) / 2 > Math.PI ? 90 : -90, r: r / radius, size, strong, share }
  }
  // In full if at all possible: on as few lines as it takes, a little smaller, or closer to the ends. Then with long words split, as rarely as it takes.
  // Its progress goes below if that leaves the name whole.
  const ways = [false, true].flatMap((split) => (a.share ? [true, false] : [false]).map((share) => ({ split, share })))
  for (const { split, share } of ways) {
    let best: Label | null = null
    for (const pad of [6, 3.5]) {
      for (const size of sizes) {
        for (let count = 1; count < (best?.lines.length ?? 6); count++) {
          const [from, to] = stretch(size, count + Number(share), pad)
          if (to - from < (share ? measure('100%', size, strong) : size)) break
          const lines = whole(title, to - from, (t) => measure(t, size, strong), count, split)
          if (!lines) continue
          best = label(lines, size, [from, to], share)
          if (!split) return best
        }
      }
    }
    if (best) return best
  }
  // Otherwise as much of it as fits.
  const size = sizes.at(-1)!
  const tries = [1, 2, 3, 4, 5].flatMap((count) => {
    const [from, to] = stretch(size, count, 3.5)
    return to - from < 31 ? [] : [{ lines: shorten(title, to - from, (t) => measure(t, size, strong), count), room: [from, to] }]
  })
  const shown = ({ lines }: { lines: string[] }) => lines.join('').length
  const best = tries.reduce((a, b) => (shown(b) > shown(a) ? b : a), tries[0])
  return best ? label(best.lines, size, best.room) : null
}

/** In a very small hub only the percentage fits. */
export function hubLabel(title: string, radius: number, measure: Measure): Label {
  const middle = (size: number) => [title, radius * 1.5, (t: string) => measure(t, size, true), 2] as const
  const size = [14, 12.5, 11.5].find((size) => whole(...middle(size), false)) ?? 14
  const lines = radius < 28 ? [] : (whole(...middle(size), false) ?? whole(...middle(size), true) ?? shorten(...middle(size)))
  return { lines, tilt: null, r: 0, size, strong: true }
}
