import { build } from 'esbuild'

export function buildDesktop(outdir) {
  return build({
    entryPoints: ['desktop/main.ts', 'desktop/preload.ts', 'desktop/storage-worker.ts'],
    outdir,
    bundle: true,
    format: 'cjs',
    outExtension: { '.js': '.cjs' },
    platform: 'node',
    target: 'node22',
    external: ['electron'],
  })
}

if (import.meta.main) await buildDesktop('out')
