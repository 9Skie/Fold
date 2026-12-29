// Runs in the page before anything else. The app lives on a clock of its own that only moves when a frame
// is filmed, so every frame shows exactly the moment it should, however long it takes to draw.
{
  let now = 1000
  let last = 0
  const start = Date.parse('2027-03-10T10:24:00') - now
  const timers = new Map()
  const seen = new WeakSet()
  let frames = new Map()
  const { port1, port2 } = new MessageChannel()
  let settled
  port1.onmessage = () => settled()
  /** Everything React still wants to do is done after this. */
  const settle = () => new Promise((done) => { settled = done; port2.postMessage(0) })

  const animate = (step) => {
    for (const a of document.getAnimations()) {
      if (!seen.has(a)) {
        seen.add(a)
        a.currentTime = 0
      } else if (step) a.currentTime = Math.min(a.currentTime + step, a.effect.getComputedTiming().endTime)
    }
  }
  if (window !== top) {
    const Real = Date
    window.Date = class extends Real {
      constructor(...args) { args.length ? super(...args) : super(start + now) }
      static now() { return start + now }
    }
    performance.now = () => now
    let id = 0
    const add = (run, wait, every) => { timers.set(++id, { run, at: now + Math.max(1, wait || 0), every }); return id }
    window.setTimeout = (run, wait, ...args) => add(() => run(...args), wait)
    window.setInterval = (run, wait, ...args) => add(() => run(...args), wait, Math.max(1, wait || 0))
    window.clearTimeout = window.clearInterval = (id) => { timers.delete(id) }
    window.requestAnimationFrame = (run) => { frames.set(++id, run); return id }
    window.cancelAnimationFrame = (id) => { frames.delete(id) }
    window.requestIdleCallback = (run) => add(() => run({ didTimeout: false, timeRemaining: () => 50 }), 1)
    window.cancelIdleCallback = window.clearTimeout
    Object.defineProperty(Event.prototype, 'timeStamp', { get: () => now })
    addEventListener('keydown', () => { last = now }, true)
    addEventListener('focusin', () => { last = now }, true)

    // What the app asks its window for. The library stays in memory.
    const ok = (value = null) => ({ ok: true, value })
    window.fold = {
      load: () => ok(JSON.parse(sessionStorage.getItem('library'))),
      save: (data) => { window.library = data; return ok() },
      checkpoint: ok,
      storeFile: async (file) => ({ id: 'storyboard', name: file.name, type: file.type, size: file.bytes.length }),
      discardUpload: async () => {},
      background() {},
      setKeys() {},
      recording() {},
      onCommand: () => () => {},
    }
  }

  window.tick = async (step) => {
    animate(step)
    now += step
    for (;;) {
      const [id, next] = [...timers].reduce((a, b) => (b[1].at < a[1].at ? b : a), [0, { at: Infinity }])
      if (next.at > now) break
      if (next.every) next.at += next.every
      else timers.delete(id)
      next.run()
    }
    const due = frames
    frames = new Map()
    for (const run of due.values()) run(now)
    await settle()
    animate(0)
    // A steady cursor while typing, then a slow blink.
    document.documentElement.classList.toggle('blink', Math.floor((now - last) / 540) % 2 === 1)
  }
}
