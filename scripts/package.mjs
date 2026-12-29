import { packager } from '@electron/packager'
import { Resvg } from '@resvg/resvg-js'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { build } from 'vite'
import { buildDesktop } from './desktop.mjs'
import { buildInstaller, windowsIcon } from './windows.mjs'
import { verifyPackage } from './verify-package.mjs'

const { values, positionals } = parseArgs({
  options: { mac: { type: 'boolean' }, win: { type: 'boolean' }, installer: { type: 'boolean' } },
  allowPositionals: true,
})
const windows = values.win || process.platform === 'win32'
if (values.mac && (windows || process.platform !== 'darwin'))
  throw new Error('Build the Mac disk image on macOS.')
if (!windows && process.platform !== 'darwin')
  throw new Error('Build the .app on macOS or use npm run package:win.')
if (positionals.length > 1) throw new Error('Expected at most one output folder.')
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const { name, productName, description, version, main, license } = pkg
const destination = path.resolve(positionals[0] ?? (values.installer ? 'release/Fold-' + version : 'release'))
const checksums = JSON.parse(
  fs.readFileSync(new URL('./checksums.json', import.meta.resolve('electron')), 'utf8'),
)

function buildIcon(folder) {
  const svg = fs.readFileSync('public/fold.svg')
  const png = (width) => new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng()
  if (windows) return windowsIcon(folder, png)
  const iconset = path.join(folder, 'Fold.iconset')
  fs.mkdirSync(iconset)
  for (const base of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const file = 'icon_' + base + 'x' + base + (scale === 2 ? '@2x' : '') + '.png'
      fs.writeFileSync(path.join(iconset, file), png(base * scale))
    }
  }
  const icon = path.join(folder, 'Fold.icns')
  execFileSync('iconutil', ['--convert', 'icns', '--output', icon, iconset])
  return icon
}

async function bundleApp(staging) {
  // Only bundle outputs from this invocation. Never copy a developer's out/ or .cache/ tree.
  const dir = path.join(staging, 'app')
  const dist = path.join(dir, 'dist')
  const notices = 'THIRD_PARTY_LICENSES.md'
  await buildDesktop(path.join(dir, 'out'))
  await build({
    build: { outDir: dist, emptyOutDir: true, copyPublicDir: false, license: { fileName: notices } },
    logLevel: 'warn',
  })
  fs.renameSync(path.join(dist, notices), path.join(staging, notices))
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name, productName, description, version, main, license }),
  )
  const [output] = await packager({
    dir,
    name: productName,
    appBundleId: 'local.fold.tasks',
    platform: windows ? 'win32' : 'darwin',
    arch: windows ? 'x64' : process.arch,
    appCategoryType: 'public.app-category.productivity',
    appVersion: version,
    appCopyright: 'Copyright © 2026 Fold contributors',
    win32metadata: { CompanyName: 'Fold contributors' },
    electronVersion: pkg.devDependencies.electron,
    download: { checksums, cacheRoot: process.env.electron_config_cache },
    prune: false,
    icon: buildIcon(staging),
    extraResource: [path.resolve('LICENSE'), path.join(staging, notices)],
    asar: true,
    // Electron Packager clears its temporary folder, so concurrent builds need their own.
    tmpdir: staging,
    out: path.join(staging, 'bundle'),
  })
  return output
}

function buildDiskImage(staging, bundle) {
  const folder = path.join(staging, 'image')
  const image = path.join(staging, 'Fold-' + version + '.dmg')
  fs.mkdirSync(folder)
  execFileSync('ditto', ['--norsrc', '--noextattr', bundle, path.join(folder, 'Fold.app')])
  fs.symlinkSync('/Applications', path.join(folder, 'Applications'))
  execFileSync('hdiutil', [
    'create', '-volname', productName, '-fs', 'HFS+', '-format', 'UDZO', '-srcfolder', folder, image,
  ], { stdio: 'inherit' })
  execFileSync('hdiutil', ['verify', image])
  return image
}

// Prepare a complete replacement on the destination volume before swapping it in.
function deliver(source, target, mac = false) {
  const parent = path.dirname(target)
  fs.mkdirSync(parent, { recursive: true })
  const temp = fs.mkdtempSync(path.join(parent, '.fold-build-'))
  const next = path.join(temp, path.basename(target))
  const prior = path.join(temp, 'previous')
  try {
    if (mac) {
      execFileSync('ditto', ['--norsrc', source, next], { stdio: 'inherit' })
      execFileSync('codesign', ['--verify', '--deep', next], { stdio: 'inherit' })
    } else fs.cpSync(source, next, { recursive: true })
    if (fs.existsSync(target)) fs.renameSync(target, prior)
    try {
      fs.renameSync(next, target)
    } catch (error) {
      if (fs.existsSync(prior)) fs.renameSync(prior, target)
      throw error
    }
    console.log('Built ' + target)
  } finally {
    if (!fs.existsSync(prior) || fs.existsSync(target)) fs.rmSync(temp, { recursive: true, force: true })
  }
}

const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'fold-package-'))
try {
  const output = await bundleApp(staging)
  const target = path.join(destination, path.basename(output))
  if (windows) {
    verifyPackage(output, pkg, true)
    if (values.installer) {
      const installer = buildInstaller(staging, output, version)
      deliver(installer, path.join(destination, path.basename(installer)))
    } else deliver(output, target)
  } else {
    const bundle = path.join(output, productName + '.app')
    // The .app travels on its own. Keep the notices normally supplied beside it.
    const resources = path.join(bundle, 'Contents', 'Resources')
    fs.copyFileSync(path.join(output, 'LICENSE'), path.join(resources, 'LICENSE.electron'))
    fs.copyFileSync(
      path.join(output, 'LICENSES.chromium.html'),
      path.join(resources, 'LICENSES.chromium.html'),
    )
    verifyPackage(bundle, pkg, false)
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' })
    // macOS file providers can add FinderInfo after copying into synced folders.
    execFileSync('codesign', ['--verify', '--strict', '--deep', bundle], { stdio: 'inherit' })
    if (values.installer) {
      const image = buildDiskImage(staging, bundle)
      deliver(image, path.join(destination, path.basename(image)))
    } else deliver(bundle, path.join(target, path.basename(bundle)), true)
  }
} finally {
  fs.rmSync(staging, { recursive: true, force: true })
}
