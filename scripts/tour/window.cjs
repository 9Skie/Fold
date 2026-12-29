// The hidden window the walkthrough is filmed in: the built app with a stage around it. It never reaches the real library.
const { app, BrowserWindow, net, protocol } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const privileges = { standard: true, secure: true, supportFetchAPI: true }
protocol.registerSchemesAsPrivileged([{ scheme: 'tour', privileges }, { scheme: 'fold-asset', privileges }])
app.setPath('userData', process.env.TOUR_HOME)
app.setActivationPolicy?.('accessory')
app.whenReady().then(() => {
  const serve = (...parts) => net.fetch(pathToFileURL(path.join(...parts)).href)
  protocol.handle('tour', ({ url }) => {
    const { pathname } = new URL(url)
    return pathname.startsWith('/app/') ? serve(process.env.TOUR_APP, pathname.slice(5)) : serve(__dirname, pathname)
  })
  // The one picture in the sample notes.
  protocol.handle('fold-asset', () => serve(__dirname, 'storyboard.svg'))
  new BrowserWindow({ show: false, width: 1280, height: 800, useContentSize: true, webPreferences: { backgroundThrottling: false } })
    .loadURL('about:blank')
})
