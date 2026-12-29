import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

export const RATE = 44100

/** What is said in a section, cut into its lines at the long pauses between them.
    Recorded with ElevenLabs: eleven_v4, the voice Harper 2.0, and [long pause] after every line. */
export function voice(section: number) {
  const file = join(import.meta.dirname, 'voice', `${section + 1}.mp3`)
  const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-f', 's16le', '-ac', '1', '-ar', String(RATE), '-'], { maxBuffer: 1e8 })
  const sound = new Int16Array(new Uint8Array(raw).buffer)
  const lines: Int16Array[] = []
  let start = -1
  let last = 0
  // A little room on both sides, so nothing sounds cut off.
  const cut = () => lines.push(sound.slice(Math.max(0, start - RATE * 0.04), last + RATE * 0.12))
  for (let i = 0; i < sound.length; i++) {
    if (Math.abs(sound[i]) < 400) continue
    if (start < 0) start = i
    else if (i - last > RATE * 0.8) {
      cut()
      start = i
    }
    last = i
  }
  cut()
  return lines
}
