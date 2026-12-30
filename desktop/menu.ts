import { Menu, type MenuItemConstructorOptions } from 'electron'
import { tr, type Label } from '../src/language'
import { accelerator, defaultKeys, type Command } from '../src/shortcuts'

export function installMenu(send: (action: string) => void, keys = defaultKeys) {
  const mac = process.platform === 'darwin'
  const command = (label: Label, id: Command | 'export' | 'backups'): MenuItemConstructorOptions => ({
    label: tr(label),
    accelerator: id === 'export' || id === 'backups' ? undefined : accelerator(keys[id]),
    click: () => send(id),
  })
  // Electron only names its own items in English.
  const role = (label: Label, role: MenuItemConstructorOptions['role']): MenuItemConstructorOptions => ({ label: tr(label), role })
  const items: MenuItemConstructorOptions[] = []
  if (mac)
    items.push({
      label: 'Fold',
      submenu: [
        role('About Fold', 'about'),
        { type: 'separator' },
        command('Settings…', 'settings'),
        { type: 'separator' },
        role('Hide Fold', 'hide'),
        role('Hide Others', 'hideOthers'),
        role('Show All', 'unhide'),
        { type: 'separator' },
        role('Quit Fold', 'quit'),
      ],
    })
  const fileActions: MenuItemConstructorOptions[] = mac
    ? [role('Close Window', 'close')]
    : [command('Settings…', 'settings'), { type: 'separator' }, role('Exit', 'quit')]
  items.push(
    {
      label: tr('File'),
      submenu: [
        command('New Task', 'new'),
        command('New List', 'newList'),
        { type: 'separator' },
        command('Search', 'search'),
        { type: 'separator' },
        command('Export a Copy…', 'export'),
        command('Restore Backup…', 'backups'),
        { type: 'separator' },
        ...fileActions,
      ],
    },
    {
      label: tr('Edit'),
      submenu: [
        command('Undo', 'undo'),
        command('Redo', 'redo'),
        command('Duplicate Task', 'duplicate'),
        { type: 'separator' },
        role('Cut', 'cut'),
        role('Copy', 'copy'),
        role('Paste', 'paste'),
        role('Paste and Match Style', 'pasteAndMatchStyle'),
        role('Select All', 'selectAll'),
      ],
    },
    {
      label: tr('View'),
      submenu: [
        command('Toggle Sidebar', 'sidebar'),
        command('Kanban', 'kanban'),
        command('Gantt', 'gantt'),
        command('Radial', 'radial'),
        { type: 'separator' },
        role('Actual Size', 'resetZoom'),
        role('Zoom In', 'zoomIn'),
        role('Zoom Out', 'zoomOut'),
        { type: 'separator' },
        role('Toggle Full Screen', 'togglefullscreen'),
      ],
    },
    mac ? {
      ...role('Window', 'windowMenu'),
      submenu: [
        role('Minimize', 'minimize'),
        role('Zoom', 'zoom'),
        { type: 'separator' },
        role('Bring All to Front', 'front'),
      ],
    } : { label: tr('Help'), submenu: [role('About', 'about')] },
  )
  Menu.setApplicationMenu(Menu.buildFromTemplate(items))
}
