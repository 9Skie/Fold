import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, type CDPSession, type ElectronApplication, type Frame, type Locator, type Page } from '@playwright/test'
import type { Data } from '../../src/model'
import { RATE } from './voice'

export const root = join(import.meta.dirname, '../..')
export const FPS = 60
/** The app is filmed at its own size, so every line of it stays sharp. */
const STAGE = { width: 1400, height: 875, left: 60, top: 33 }
const APP = { width: 1280, height: 740 }

type Point = { x: number; y: number }
type Camera = Point & { zoom: number }
/** What is on the page, or a part of it: 0 is its left or top, 1 its right or bottom. */
type Target = Point | Locator | [Locator, number, number]
/** How one section leaves the app, and the next one finds it. */
export interface Scene { library: Data; storage: Record<string, string>; at: Point; scroll?: [string, number, number][] }
/** `every` so many frames, for a quick look. Nothing at all to only play it through. */
export interface Shot { file: string; width: number; every: number }

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
/** Starts and stops the way a hand does. */
const ease = (t: number) => t ** 3 * (t * (6 * t - 15) + 10)
const whole: Camera = { x: APP.width / 2, y: APP.height / 2, zoom: 1 }

/** Plays the app with a visible pointer, one frame at a time. */
export class Film {
  frames = 0
  /** Every line of the voice, and the frame it starts at. */
  readonly spoken: { at: number; line: Int16Array }[] = []
  private quiet = 0
  private at: Point
  private camera = whole
  private pan?: { from: Camera; to: Camera; start: number; length: number }
  private shown?: Point
  private encoder?: ReturnType<typeof spawn>
  private encoded?: Promise<void>

  private constructor(
    private electron: ElectronApplication,
    readonly page: Page,
    readonly app: Frame,
    private cdp: CDPSession,
    private scene: Scene,
    private lines: Int16Array[],
    private home: string,
    private shot?: Shot,
  ) {
    this.at = scene.at
  }

  static async open(scene: Scene, lines: Int16Array[], shot?: Shot) {
    const home = mkdtempSync(join(tmpdir(), 'fold-tour-'))
    // The window starts at this scale too. With the screen's own, something beside the pointer would light up instead of what's under it.
    const scale = (shot?.width ?? STAGE.width) / STAGE.width
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env as Record<string, string>
    const instance = await electron.launch({
      cwd: root,
      args: [`--force-device-scale-factor=${scale}`, join(import.meta.dirname, 'window.cjs')],
      env: { ...env, TOUR_HOME: home, TOUR_APP: join(root, 'dist') },
    })
    const page = await instance.firstWindow()
    page.on('pageerror', (e) => console.error('In the page:', e.message))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: STAGE.width, height: STAGE.height, deviceScaleFactor: scale, mobile: false })
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
    await page.addInitScript({ path: join(import.meta.dirname, 'clock.js') })
    await page.goto('tour://stage/stage.html')
    await page.evaluate(async ({ library, storage }) => {
      sessionStorage.setItem('library', JSON.stringify(library))
      for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value)
      const frame = document.querySelector('iframe')!
      frame.src = 'app/index.html'
      await new Promise((done) => { frame.onload = done })
    }, scene)
    const app = page.frame({ url: /app\/index/ })!
    await app.addStyleTag({ content: '* { caret-animation: manual; } .blink :is(input, textarea) { caret-color: transparent !important; }' })
    await app.locator('.app').waitFor()
    await app.evaluate((scroll) => {
      for (const [of, left, top] of scroll) document.querySelector(of)?.scrollTo(left, top)
    }, scene.scroll ?? [])
    await page.evaluate(`frame.contentWindow.focus()`)
    // Real time stands still. Only the film moves things along.
    await cdp.send('Animation.enable')
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 })
    const film = new Film(instance, page, app, cdp, scene, [...lines], home)
    await film.wait(0.6)
    film.frames = 0
    if (shot) film.roll(shot)
    return film
  }

  private roll(shot: Shot) {
    this.shot = shot
    const color = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709']
    this.encoder = spawn('ffmpeg', [
      '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS / shot.every), '-c:v', 'png', '-i', '-',
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '19',
      '-g', String(FPS * 2), ...color, shot.file,
    ], { stdio: ['pipe', 'inherit', 'inherit'] })
    this.encoded = new Promise((done, stop) => this.encoder!.on('close', (code) => code ? stop(new Error('ffmpeg stopped')) : done()))
  }

  /** Ends the section. The next one goes on from what it returns. */
  async close(): Promise<Scene> {
    if (this.lines.length) throw new Error(`${this.lines.length} lines were never said`)
    const { library, storage, scroll } = await this.app.evaluate(() => ({
      library: (window as unknown as { library?: Data }).library,
      storage: Object.fromEntries(Object.entries(localStorage)),
      scroll: ['.board', '.g-scroll'].flatMap((of): [string, number, number][] => {
        const el = document.querySelector(of)
        return el ? [[of, el.scrollLeft, el.scrollTop]] : []
      }),
    }))
    await this.electron.close()
    rmSync(this.home, { recursive: true, force: true })
    this.encoder?.stdin!.end()
    await this.encoded
    return { library: library ?? this.scene.library, storage, scroll, at: this.at }
  }

  /* One frame after another */
  async frame(count = 1) {
    for (; count > 0; count--) {
      this.frames++
      if (this.pan) {
        const { from, to, start, length } = this.pan
        const t = ease(clamp((this.frames - start) / length, 0, 1))
        this.camera = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, zoom: from.zoom + (to.zoom - from.zoom) * t }
        if (t === 1) this.pan = undefined
      }
      const { zoom } = this.camera
      // It never looks past the edge of the window.
      const left = clamp(this.camera.x, APP.width / zoom / 2, APP.width * (1 - 0.5 / zoom)) - APP.width / zoom / 2
      const top = clamp(this.camera.y, APP.height / zoom / 2, APP.height * (1 - 0.5 / zoom)) - APP.height / zoom / 2
      const at = { x: STAGE.left + (this.at.x - left) * zoom, y: STAGE.top + (this.at.y - top) * zoom }
      if (at.x !== this.shown?.x || at.y !== this.shown?.y) await this.page.mouse.move(at.x, at.y)
      this.shown = at
      await this.page.evaluate(
        `step(${1000 / FPS}, 'translate(${-left * zoom}px, ${-top * zoom}px) scale(${zoom})', ${JSON.stringify(at)}, ${JSON.stringify(this.at)})`,
      )
      if (this.frames % (this.shot?.every ?? 4)) continue
      // Without a picture it still has to be drawn now and then, or nothing that waits for that would go on.
      if (!this.shot) {
        await this.stage('new Promise(requestAnimationFrame)')
        continue
      }
      const picture = await this.cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
      const { stdin } = this.encoder!
      if (stdin!.write(Buffer.from(picture.data, 'base64'))) continue
      await Promise.race([new Promise((ready) => stdin!.once('drain', ready)), this.encoded])
    }
  }
  wait = (seconds: number) => this.frame(Math.round(seconds * FPS))

  /* What you hear and read, and what the camera looks at */
  stage = (script: string) => this.page.evaluate(script)
  /** Until the voice has finished its line. */
  done = () => this.frame(this.quiet - this.frames)
  private speak() {
    const line = this.lines.shift()
    if (!line) throw new Error('There is no voice for this line')
    this.spoken.push({ at: this.frames, line })
    this.quiet = this.frames + Math.round((line.length / RATE + 0.25) * FPS)
  }
  /** The next line, under the window. */
  async say(html: string) {
    await this.done()
    await this.stage(`say(${JSON.stringify(html)})`)
    this.speak()
  }
  /** The next line, on a card over everything. */
  async card(title: string, text: string) {
    await this.done()
    await this.stage(`say(''); pointer.className = 'away'; card.className = ''; card.innerHTML = '<img src="app/fold.svg"><h1>${title}</h1><p>${text}</p>'`)
    // The film opens on its card. It doesn't fade in over the app.
    if (!this.frames) await this.stage('document.getAnimations().forEach((a) => a.cancel())')
    this.speak()
  }
  async look(target?: Target, zoom = 1, seconds = 0.9) {
    const to = target ? { ...(await this.point(target)), zoom } : whole
    // Panning to where the view already ends would only look like a delay.
    const inside = (at: number, room: number) => clamp(at, room / to.zoom / 2, room * (1 - 0.5 / to.zoom))
    this.pan = {
      from: this.camera,
      to: { x: inside(to.x, APP.width), y: inside(to.y, APP.height), zoom: to.zoom },
      start: this.frames,
      length: seconds * FPS,
    }
  }

  /* The pointer and the keys */
  async point(target: Target): Promise<Point> {
    if ('x' in target) return target
    const [of, x, y] = Array.isArray(target) ? target : [target, 0.5, 0.5]
    const box = await of.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect()
      return { left, top, width, height }
    }, undefined, { timeout: 4000 })
    return { x: box.left + box.width * x, y: box.top + box.height * y }
  }
  async go(target: Target, seconds?: number) {
    const to = await this.point(target)
    const from = this.at
    const [dx, dy] = [to.x - from.x, to.y - from.y]
    const far = Math.hypot(dx, dy)
    if (far < 1) return
    const count = Math.round((seconds ?? clamp(0.34 + far / 1500, 0.4, 0.95)) * FPS)
    // A hand never moves in a perfectly straight line.
    const bend = (dx > 0 ? 0.045 : -0.045) * Math.min(far, 500)
    for (let i = 1; i <= count; i++) {
      const t = ease(i / count)
      const off = Math.sin(Math.PI * t) * bend
      this.at = { x: from.x + dx * t + (dy / far) * off, y: from.y + dy * t - (dx / far) * off }
      await this.frame()
    }
  }
  async click(target?: Target, { button = 'left', key, count = 1 }: { button?: 'left' | 'right'; key?: string; count?: number } = {}) {
    if (target) await this.go(target)
    await this.frame(5)
    if (key) await this.page.keyboard.down(key)
    for (let clickCount = 1; clickCount <= count; clickCount++) {
      await this.stage('press()')
      await this.page.mouse.down({ button, clickCount })
      await this.frame(5)
      await this.page.mouse.up({ button, clickCount })
      await this.frame(5)
    }
    if (key) await this.page.keyboard.up(key)
  }
  /** Through every place in turn. It rests a moment on the last one before letting go. */
  async drag(from: Target, ...to: (Target | (() => Promise<Target>))[]) {
    await this.go(from)
    await this.frame(7)
    await this.stage('press()')
    await this.page.mouse.down()
    await this.frame(6)
    for (const next of to) {
      const target = typeof next === 'function' ? await next() : next
      const far = await this.point(target)
      await this.go(target, clamp(0.5 + Math.hypot(far.x - this.at.x, far.y - this.at.y) / 900, 0.6, 1.3))
      await this.frame(16)
    }
    await this.page.mouse.up()
    await this.frame(6)
  }
  /** Brings a picture in from outside the window and lets go of it here. */
  async bring(picture: string, target: Target) {
    await this.go({ x: APP.width + 80, y: APP.height * 0.7 })
    await this.stage(`carry('${picture}')`)
    await this.go(target, 1.2)
    const over = (type: string) => this.app.evaluate(({ type, at }) => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File(['picture'], 'storyboard.png', { type: 'image/png' }))
      document.elementFromPoint(at.x, at.y)!.dispatchEvent(
        new DragEvent(type, { dataTransfer, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true }),
      )
    }, { type, at: this.at })
    await over('dragover')
    await this.frame(24)
    await over('drop')
    await this.stage('carry()')
    await this.frame(6)
  }
  async type(text: string) {
    let turn = text.length
    for (const letter of text) {
      if (letter === '\n') await this.page.keyboard.press('Enter')
      else await this.page.keyboard.type(letter)
      turn = (turn * 7 + letter.charCodeAt(0)) % 5
      await this.frame(3 + (letter === ' ' ? 1 : 0) + (turn > 2 ? 1 : 0))
    }
  }
  async press(key: string) {
    await this.page.keyboard.press(key)
    await this.frame(4)
  }
}
