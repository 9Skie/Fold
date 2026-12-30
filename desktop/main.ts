import { installMenu } from './menu'
import { readKeys } from '../src/shortcuts'
import { explain, languageOf, setLanguage, tr } from '../src/language'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  protocol,
  session,
  shell,
} from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { StorageClient } from './storage-client'
import { saveWindow, windowOptions } from './window-state'
import type { Data } from '../src/model'

app.setName('Fold')
const home = path.resolve(process.env.FOLD_TEST_HOME || path.join(app.getPath('appData'), 'Fold'))
fs.mkdirSync(home, { recursive: true, mode: 0o700 })
app.setPath('userData', home)
const windowFile = path.join(home, 'window.json')
const page = pathToFileURL(path.join(__dirname, '../dist/index.html')).href
const backgroundTest = !!process.env.FOLD_TEST_HOME
const mac = process.platform === 'darwin'
let window: BrowserWindow | null = null
let quitting = false
protocol.registerSchemesAsPrivileged([{ scheme: 'fold-asset', privileges: { standard: true, secure: true } }])

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
function sendCommand(action: string) {
  if (!backgroundTest) showWindow()
  window?.webContents.send('command', action)
}

function registerStorage(library: StorageClient) {
  const check = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => {
    if (
      e.senderFrame?.url !== page ||
      e.sender !== window?.webContents ||
      e.senderFrame !== e.sender.mainFrame
    )
      throw new Error('Unexpected frame')
  }
  const reply = async (e: Electron.IpcMainEvent, action: () => Promise<unknown>) => {
    try {
      check(e)
      e.returnValue = { ok: true, value: await action() }
    } catch (err) {
      e.returnValue = { ok: false, error: message(err) }
    }
  }
  ipcMain.on('library:load', (e) => reply(e, () => library.call('load')))
  ipcMain.on('library:save', (e, data: Data, purge: boolean) =>
    reply(e, () => library.call('save', data, purge === true)),
  )
  ipcMain.on('library:checkpoint', (e) => reply(e, () => library.call('checkpoint')))
  ipcMain.on('library:restore', (e, name, token) => reply(e, () => library.call('restore', name, token)))
  ipcMain.handle('library:changes', (e, changes) => {
    check(e)
    return library.call('saveChanges', changes)
  })
  ipcMain.handle('library:backups', (e) => {
    check(e)
    return library.call('backups')
  })
  ipcMain.handle('library:choose-backup', async (e) => {
    check(e)
    const choice = await dialog.showOpenDialog(window!, {
      title: tr('Choose Fold.json from an exported library'),
      buttonLabel: tr('Preview'),
      filters: [{ name: tr('Fold library'), extensions: ['json'] }],
      properties: ['openFile'],
    })
    if (choice.canceled) return null
    return library.call('chooseBackup', choice.filePaths[0])
  })
  ipcMain.handle('library:preview', (e, name) => {
    check(e)
    return library.call('inspectBackup', name)
  })
  ipcMain.handle('file:copy', (e, id) => {
    check(e)
    return library.call('copyFile', id)
  })
  ipcMain.on('window:menu', (e, keys, language) => {
    if (e.sender !== window?.webContents || e.senderFrame?.url !== page) return
    setLanguage(language)
    installMenu(sendCommand, readKeys(keys))
  })
  ipcMain.on('window:recording', (e, active) => {
    if (e.sender === window?.webContents && e.senderFrame?.url === page)
      e.sender.setIgnoreMenuShortcuts(active === true)
  })
  // What shows at the edges while the window is being resized. It follows the theme.
  ipcMain.on('window:background', (e, color: unknown) => {
    if (e.sender === window?.webContents && typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) window.setBackgroundColor(color)
  })
  ipcMain.handle('library:reveal', (e) => {
    check(e)
    return shell.openPath(library.root)
  })
  ipcMain.handle('file:store', (e, file) => {
    check(e)
    return library.call('storeFile', file)
  })
  ipcMain.handle('file:discard-upload', (e, id) => {
    check(e)
    return library.call('discardUpload', id)
  })
  ipcMain.handle('file:open', async (e, id) => {
    check(e)
    // Tests run out of sight, so they must not open other apps on the screen.
    if (backgroundTest) return
    const { file } = await library.call('asset', id)
    if (/\.(png|jpe?g|heic|gif|webp|pdf|bmp|avif|txt|md|mp4|mov|wav|mp3)$/i.test(file)) {
      const result = await shell.openPath(file)
      if (result) throw new Error('Couldn’t open this file.')
    } else shell.showItemInFolder(file)
  })
  ipcMain.handle('library:export', async (e, data) => {
    check(e)
    const choice = await dialog.showOpenDialog(window!, {
      title: tr('Save a copy of your library'),
      buttonLabel: tr('Export here'),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (choice.canceled) return false
    const folder = await library.call('exportTo', choice.filePaths[0], data)
    if (!backgroundTest) shell.showItemInFolder(folder)
    return true
  })
  protocol.handle('fold-asset', async (request) => {
    const url = new URL(request.url)
    if (url.hostname !== 'local') return new Response(null, { status: 403 })
    try {
      const { attachment: a, file } = await library.call('asset', url.pathname.slice(1))
      if (!/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(a.type)) return new Response(null, { status: 415 })
      return new Response(new Uint8Array(await fs.promises.readFile(file)), {
        headers: { 'Content-Type': a.type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}

function showWindow() {
  if (window) {
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    return
  }
  const win = new BrowserWindow({
    ...windowOptions(windowFile),
    show: false,
    title: 'Fold',
    backgroundColor: '#1b1b1d',
    ...(mac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 18, y: 19 } } : {}),
    webPreferences: {
      backgroundThrottling: !backgroundTest,
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
      // The date field follows Fold's language, not the system's.
      enableBlinkFeatures: 'LangAttributeAwareFormControlUI',
    },
  })
  window = win
  // In native full screen, Escape belongs to the window before any editor or dialog.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'Escape' || !win.isFullScreen()) return
    event.preventDefault()
    if (!input.isAutoRepeat) win.setFullScreen(false)
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?:\/\/|mailto:)/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.on('closed', () => {
    window = null
  })
  win.on('close', (e) => {
    saveWindow(windowFile, win)
    if (mac && !quitting) {
      e.preventDefault()
      win.hide()
    }
  })
  win.webContents.on('will-prevent-unload', (e) => {
    const discard = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: tr('Fold could not save your latest changes.'),
      detail: tr('You can return to the app and export a copy before closing.'),
      buttons: [tr('Stay in Fold'), tr('Discard changes')],
      cancelId: 0,
      defaultId: 0,
    })
    if (discard === 1) e.preventDefault()
    else quitting = false
  })
  if (!backgroundTest) win.once('ready-to-show', () => win.show())
  win.loadURL(page).catch((err) => dialog.showErrorBox(tr('Could not open Fold'), explain(err)))
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (app.isReady()) showWindow()
  })
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('window-all-closed', () => {
    if (!mac) app.quit()
  })
  app
    .whenReady()
    .then(() => {
      setLanguage(languageOf(app.getLocale()))
      if (mac && backgroundTest) app.setActivationPolicy('accessory')
      session.defaultSession.setPermissionRequestHandler((_web, _perm, reply) => reply(false))
      session.defaultSession.setPermissionCheckHandler(() => false)
      registerStorage(new StorageClient(path.join(home, 'Library')))
      installMenu(sendCommand)
      showWindow()
      app.on('activate', showWindow)
    })
    .catch((error) => {
      dialog.showErrorBox(tr('Could not start Fold'), explain(error))
      app.quit()
    })
}
