import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from '../src/bridge'

const api: Bridge = {
  saveChanges: (changes) => ipcRenderer.invoke('library:changes', changes),
  checkpoint: () => ipcRenderer.sendSync('library:checkpoint'),
  backups: () => ipcRenderer.invoke('library:backups'),
  chooseBackup: () => ipcRenderer.invoke('library:choose-backup'),
  previewBackup: (name) => ipcRenderer.invoke('library:preview', name),
  restoreBackup: (name, token) => ipcRenderer.sendSync('library:restore', name, token),
  copyFile: (id) => ipcRenderer.invoke('file:copy', id),
  load: () => ipcRenderer.sendSync('library:load'),
  save: (data, purge) => ipcRenderer.sendSync('library:save', data, purge),
  storeFile: (file) => ipcRenderer.invoke('file:store', file),
  discardUpload: (id) => ipcRenderer.invoke('file:discard-upload', id),
  openFile: (id) => ipcRenderer.invoke('file:open', id),
  reveal: () => ipcRenderer.invoke('library:reveal'),
  exportLibrary: (data) => ipcRenderer.invoke('library:export', data),
  background: (color) => ipcRenderer.send('window:background', color),
  setMenu: (keys, language) => ipcRenderer.send('window:menu', keys, language),
  recording: (active) => ipcRenderer.send('window:recording', active),
  onCommand: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, name: string) => callback(name)
    ipcRenderer.on('command', handler)
    return () => ipcRenderer.removeListener('command', handler)
  },
}
contextBridge.exposeInMainWorld('fold', api)
