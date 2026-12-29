// Films the walkthrough from the built app: npm run build && npm run tour
// A quick look at sections 2 and 3 only, in .cache/tour: npm run tour 2 3
import { execFileSync } from 'node:child_process'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Film, FPS, root, type Scene, type Shot } from './tour/film'
import { opening, sections } from './tour/story'
import { RATE, voice } from './tour/voice'

const folder = join(root, '.cache/tour')
const at = (name: string) => join(folder, name)
mkdirSync(folder, { recursive: true })
const asked = process.argv.slice(2).map((n) => Number(n) - 1)
const wanted = asked.length ? asked : sections.map((_, n) => n)

async function play(n: number, from: Scene, shot?: Shot) {
  const film = await Film.open(from, voice(n), shot)
  try {
    await sections[n].play(film)
    await film.done()
  } catch (e) {
    await film.page.screenshot({ path: at(`failed-${n + 1}.png`) }).catch(() => {})
    console.error(`${sections[n].name} stopped after ${(film.frames / FPS).toFixed(1)} s`)
    throw e
  }
  const { frames, spoken } = film
  return { length: frames / FPS, spoken, scene: await film.close() }
}

// Every section starts with what the one before it left behind. So first they play once, unseen.
const scenes = [opening()]
for (let n = 0; n < Math.max(...wanted); n++) scenes.push((await play(n, scenes[n])).scene)

// Then a few are filmed at the same time.
const files = wanted.map((n) => at(`${asked.length ? 'look' : 'film'}-${n + 1}.mp4`))
const filmed: Awaited<ReturnType<typeof play>>[] = []
const queue = [...wanted.keys()]
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
    const n = wanted[i]
    filmed[i] = await play(n, scenes[n], asked.length ? { file: files[i], width: 1120, every: 6 } : { file: files[i], width: 2560, every: 1 })
    console.log(`${n + 1} ${sections[n].name}: ${filmed[i].length.toFixed(1)} s`)
  }
}))

if (!asked.length) {
  let time = 0
  const starts = filmed.map(({ length }, n) => {
    const at = Math.round(time * 1000) / 1000
    time += length
    return { name: sections[n].name, at }
  })
  const sound = new Int16Array(Math.ceil(time * RATE))
  filmed.forEach(({ spoken }, n) => {
    for (const { at, line } of spoken) sound.set(line, Math.round((starts[n].at + at / FPS) * RATE))
  })
  writeFileSync(at('voice.raw'), new Uint8Array(sound.buffer))
  writeFileSync(at('parts.txt'), files.map((file) => `file '${file}'\n`).join(''))
  const film = join(root, 'src/walkthrough.mp4')
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', at('parts.txt'), '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', at('voice.raw'),
    '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', film,
  ])
  writeFileSync(join(root, 'src/walkthrough.json'), JSON.stringify({ length: Math.round(time * 1000) / 1000, sections: starts }, null, 2) + '\n')
  console.log(`${film}: ${time.toFixed(0)} s, ${(statSync(film).size / 1e6).toFixed(1)} MB`)
}
