import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { Data } from 'resedit'

export function windowsIcon(folder, png) {
  const file = path.join(folder, 'Fold.ico')
  const icon = new Data.IconFile()
  for (const size of [16, 24, 32, 48, 64, 128, 256]) {
    icon.icons.push({ data: Data.RawIconItem.from(png(size), size, size, 32) })
  }
  fs.writeFileSync(file, new Uint8Array(icon.generate()))
  return file
}

export function buildInstaller(staging, output, version) {
  // Uninstall only files we shipped. Never remove user files or recursively delete a directory.
  const files = []
  const dirs = []
  for (const entry of fs.readdirSync(output, { recursive: true, withFileTypes: true })) {
    const name = path.relative(output, path.join(entry.parentPath, entry.name)).split(path.sep).join('\\')
    if (/["$\r\n]/.test(name)) throw new Error('Unexpected installer filename: ' + name)
    if (entry.isDirectory()) dirs.push('RMDir "$INSTDIR\\' + name + '"')
    else files.push('Delete "$INSTDIR\\' + name + '"')
  }
  fs.writeFileSync(path.join(staging, 'uninstall.nsh'), [...files, ...dirs.sort().reverse()].join('\n'))
  fs.copyFileSync('scripts/windows.nsi', path.join(staging, 'windows.nsi'))
  const flag = process.platform === 'win32' ? '/' : '-'
  try {
    execFileSync(
      process.env.MAKENSIS || 'makensis',
      [flag + 'V2', flag + 'WX', flag + 'DVERSION=' + version, 'windows.nsi'],
      { cwd: staging, stdio: 'inherit' },
    )
  } catch (error) {
    if (error.code === 'ENOENT')
      throw new Error('Install NSIS 3 and put makensis on PATH, or set MAKENSIS to its executable.')
    throw error
  }
  return path.join(staging, 'Fold-' + version + '-windows-x64-setup.exe')
}
