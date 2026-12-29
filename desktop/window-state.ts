import { screen, type BrowserWindow, type Rectangle } from 'electron'
import fs from 'node:fs'

type Placement = { displayId: number; workArea: Rectangle; bounds: Rectangle }

function valid(rect: Rectangle | undefined) {
  return rect && [rect.x, rect.y, rect.width, rect.height].every(Number.isSafeInteger)
    && rect.width > 0 && rect.height > 0
}

function read(file: string): Placement | undefined {
  try {
    const saved: Placement = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (valid(saved.workArea) && valid(saved.bounds)) return saved
  } catch {
    // First launch or an unreadable preference. The library is independent of it.
  }
}

export function windowOptions(file: string) {
  const saved = read(file)
  const display = screen.getAllDisplays().find((d) => d.id === saved?.displayId)
    ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const area = display.workArea
  const minWidth = Math.min(860, area.width)
  const minHeight = Math.min(580, area.height)
  if (!saved) return { ...area, minWidth, minHeight }

  // Preserve the same share of the desktop when its resolution or usable area changes.
  const { workArea: old, bounds } = saved
  const sx = area.width / old.width
  const sy = area.height / old.height
  const fit = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(n)))
  const width = fit(bounds.width * sx, minWidth, area.width)
  const height = fit(bounds.height * sy, minHeight, area.height)
  const x = area.x + fit((bounds.x - old.x) * sx, 0, area.width - width)
  const y = area.y + fit((bounds.y - old.y) * sy, 0, area.height - height)
  return { x, y, width, height, minWidth, minHeight }
}

export function saveWindow(file: string, win: BrowserWindow) {
  const zoomed = win.isMaximized() && !win.isFullScreen() && !win.isMinimized()
  const bounds = zoomed ? win.getBounds() : win.getNormalBounds()
  const { id, workArea } = screen.getDisplayMatching(bounds)
  const saved: Placement = { displayId: id, workArea, bounds: zoomed ? workArea : bounds }
  try {
    fs.writeFileSync(file, JSON.stringify(saved), { mode: 0o600 })
  } catch {
    // A window preference must never prevent quitting.
  }
}
