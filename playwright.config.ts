import { defineConfig } from '@playwright/test'

// npm run test:app uses the packaged executable unless an installed copy was specified.
if (process.env.npm_lifecycle_event === 'test:app') {
  process.env.FOLD_APP ||= process.platform === 'win32'
    ? 'release/Fold-win32-x64/Fold.exe'
    : `release/Fold-darwin-${process.arch}/Fold.app/Contents/MacOS/Fold`
}

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 30000,
  // Every test opens its own app on its own library, so they can run side by side.
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: 'line',
})
