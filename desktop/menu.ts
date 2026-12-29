import { Menu, type MenuItemConstructorOptions } from 'electron'
import { accelerator, defaultKeys, type Command } from '../src/shortcuts'

export function installMenu(send: (action: string) => void, keys = defaultKeys) {
  const mac = process.platform === 'darwin'
  const command = (label: string, id: Command | 'export' | 'backups'): MenuItemConstructorOptions => ({
    label,
    accelerator: id === 'export' || id === 'backups' ? undefined : accelerator(keys[id]),
    click: () => send(id),
  })
  const items: MenuItemConstructorOptions[] = []
  if (mac)
    items.push({
      label: 'Fold',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        command('Settings…', 'settings'),
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    })
  const fileActions: MenuItemConstructorOptions[] = mac
    ? [{ role: 'close' }]
    : [command('Settings…', 'settings'), { type: 'separator' }, { role: 'quit' }]
  items.push(
    {
      label: 'File',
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
      label: 'Edit',
      submenu: [
        command('Undo', 'undo'),
        command('Redo', 'redo'),
        command('Duplicate Task', 'duplicate'),
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        command('Toggle Sidebar', 'sidebar'),
        command('Kanban', 'kanban'),
        command('Gantt', 'gantt'),
        command('Radial', 'radial'),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    mac ? { role: 'windowMenu' } : { label: 'Help', submenu: [{ role: 'about' }] },
  )
  Menu.setApplicationMenu(Menu.buildFromTemplate(items))
}
