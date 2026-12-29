import path from 'node:path'
import config from './playwright.config'

// Test the actual executable, including when FOLD_APP points at a separately installed copy.
process.env.FOLD_APP ||= path.resolve(
  process.platform === 'win32'
    ? 'release/Fold-win32-x64/Fold.exe'
    : `release/Fold-darwin-${process.arch}/Fold.app/Contents/MacOS/Fold`,
)

export default config
