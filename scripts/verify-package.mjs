import { extractFile, listPackage } from '@electron/asar'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { NtExecutable, NtExecutableResource, Resource } from 'resedit'

/** Check a packaged app without executing it. Also runs on a Mac cross-building for Windows. */
export function verifyPackage(bundle, pkg, windows) {
  const resources = path.join(bundle, windows ? 'resources' : 'Contents/Resources')
  const archive = path.join(resources, 'app.asar')
  const paths = listPackage(archive).map((entry) => entry.replaceAll('\\', '/').replace(/^\//, ''))
  const entrypoints = ['out/main.cjs', 'out/preload.cjs', 'out/storage-worker.cjs']
  const expected = ['package.json', 'dist', 'dist/assets', 'dist/index.html', 'out', ...entrypoints]
  assert.deepEqual(paths.filter((p) => !p.startsWith('dist/assets/')).sort(), expected.sort())
  const manifest = JSON.parse(extractFile(archive, 'package.json').toString())
  for (const key of ['version', 'main', 'productName', 'license']) assert.equal(manifest[key], pkg[key])
  const movies = paths.filter((p) => p.endsWith('.mp4')).map((p) => extractFile(archive, path.normalize(p)))
  for (const movie of ['src/walkthrough.mp4', 'src/walkthrough.zh-CN.mp4'])
    assert.ok(movies.some((m) => m.equals(fs.readFileSync(movie))), movie + ' is missing or stale')
  assert.ok(fs.readFileSync(path.join(resources, 'LICENSE')).equals(fs.readFileSync('LICENSE')))
  const notices = fs.readFileSync(path.join(resources, 'THIRD_PARTY_LICENSES.md'), 'utf8')
  for (const name of Object.keys(pkg.dependencies))
    assert.ok(notices.includes('## ' + name + ' - '), 'Missing notice for ' + name)
  if (!windows) return

  const executable = NtExecutable.from(fs.readFileSync(path.join(bundle, 'Fold.exe')))
  assert.equal(executable.newHeader.fileHeader.machine, 0x8664, 'Expected Windows x64')
  const { entries } = NtExecutableResource.from(executable)
  const [version] = Resource.VersionInfo.fromEntries(entries)
  const info = version.getStringValues(version.getAllLanguagesForStringValues()[0])
  assert.equal(info.ProductName, pkg.productName)
  assert.equal(info.ProductVersion, pkg.version)
  assert.equal(info.OriginalFilename, 'Fold.exe')
  const [icons] = Resource.IconGroupEntry.fromEntries(entries)
  assert.ok(
    icons.icons.some((icon) => icon.width === 0 || icon.width === 256),
    'Missing 256px Windows icon',
  )
}
