# Developing Fold

[Overview](../README.md) · [User guide](guide.md) · [Local builds](#local-builds)

Use Node.js 26 and npm. Run commands from the repository root. The lockfile pins dependencies. The first desktop run or package build may download the matching Electron runtime.

```sh
npm ci
npm run check
```

`npm run check` runs the logic and storage tests, type-checks the project, builds the renderer and desktop processes, and runs the Playwright suite against Electron. The app tests run in a graphical desktop session with hidden windows and a separate temporary library for each test.

## Development commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Open a Vite development server on loopback. The browser preview saves to browser storage and lacks desktop file operations. |
| `npm start` | Build and run the desktop app using the normal library. Quit any other copy first. |
| `npm run typecheck` | Check TypeScript in the app, tests, scripts, and configuration. |
| `npm test` | Run the logic, storage, and recovery tests without opening Electron. |
| `npm run test:e2e` | Build and run all desktop interactions on temporary libraries. |
| `npm run test:e2e -- tests/nesting.spec.ts --workers=1` | Run just the deep Kanban navigation tests. |
| `npm run package` | Build the unpacked app for local testing on the current platform. |
| `npm run package:win` | Build the unpacked Windows x64 app for inspection or testing. |
| `npm run test:app` | Test an existing packaged app on its target OS. |
| `npm run build` | Build the renderer in `dist/` and desktop entry points in `out/`. |

The sample data in [tests/example.ts](../tests/example.ts) and [scripts/tour/story.ts](../scripts/tour/story.ts) is fictional. The test harness sets `FOLD_TEST_HOME` to isolate both the library and preferences. Use made-up tasks when sharing bug reports and screenshots. Never attach a real library or export.

## Local builds

The [packager](../scripts/package.mjs) builds in a fresh temporary directory and checks the app archive, metadata, walkthrough, and license notices. Each installer command writes a single file to `release/Fold-<version>/`.

| Platform | Command | Installer |
| --- | --- | --- |
| Mac | `npm run installer:mac` | `Fold-<version>.dmg` |
| Windows x64 | `npm run installer:win` | `Fold-<version>-windows-x64-setup.exe` |

Build the Mac disk image on an Apple silicon Mac with native Node.js, `iconutil`, `codesign`, `ditto`, and `hdiutil`. The build signs the app ad hoc and verifies the signature and disk image. It does not submit anything for notarization.

The experimental Windows build runs on macOS or Windows with [NSIS 3](https://nsis.sourceforge.io/). Put `makensis` on PATH or set `MAKENSIS` to its executable. On a Mac, [Homebrew provides makensis](https://formulae.brew.sh/formula/makensis). The build checks the Windows architecture, icon, product name, and version. The app and installer are unsigned.

The installer targets `%LOCALAPPDATA%\Programs\Fold` for the current user. The library lives separately in `%APPDATA%\Fold\Library`. The uninstaller uses a manifest of application files and leaves the library in place.

### Check the actual build

For an unpacked development build, run `npm run package` followed by `npm run test:app` on the target OS. To test an installed copy, set `FOLD_APP` to its absolute executable path. On Windows, run these lines in PowerShell after installing Fold and closing it.

```powershell
$env:FOLD_APP = "$env:LOCALAPPDATA\Programs\Fold\Fold.exe"
try { npm run test:app } finally { Remove-Item Env:FOLD_APP }
```

Before marking a platform build as tested, try it in a clean desktop account. Check launch, keyboard shortcuts, selection, drag and drop, attachments, export, restore, and a quit and reopen. For the Windows installer, also check the Start menu entry, uninstall, and reinstall using a disposable library. Keep [Electron’s distribution guidance](https://www.electronjs.org/docs/latest/tutorial/application-distribution) and [signing documentation](https://www.electronjs.org/docs/latest/tutorial/code-signing) handy for a public binary release.

## Screenshots and walkthrough

After `npm run build`, run `npm run screens` to capture the real interface in `.cache/screens/`. The short-film screenshots for the README and the guide are `kanban`, `gantt`, and `radial`, each ending in `-dark.png` and `-light.png`. Add `-- .cache/screens guide` to take only those. Review them before copying them into `docs/images/`.

Both desktop builds include the same narrated walkthrough. The source recordings are in `scripts/tour/voice/`. The optional recording tools require FFmpeg. Use `npm run tour -- 1` to preview one section in `.cache/tour/`. Running `npm run tour` without section numbers replaces `src/walkthrough.mp4` and `src/walkthrough.json`.

## Code map

| Area | Entry points |
| --- | --- |
| Navigation and views | [useWorkspace.ts](../src/useWorkspace.ts), [Board.tsx](../src/Board.tsx), [Gantt.tsx](../src/Gantt.tsx), [Radial.tsx](../src/Radial.tsx) |
| Changes and Undo | [store.ts](../src/store.ts), [operations.ts](../src/operations.ts), [batch.ts](../src/batch.ts), [taskEdits.ts](../src/taskEdits.ts) |
| Progress and task trees | [progress.ts](../src/progress.ts), [cardNavigation.ts](../src/cardNavigation.ts), [cardTurn.ts](../src/cardTurn.ts) |
| Desktop boundary | [main.ts](../desktop/main.ts), [preload.ts](../desktop/preload.ts), [bridge.ts](../src/bridge.ts) |
| Saving and recovery | [persistence.ts](../src/persistence.ts), [storage-worker.ts](../desktop/storage-worker.ts), [session.ts](../desktop/session.ts), [library.ts](../desktop/library.ts), [portable.ts](../desktop/portable.ts) |
