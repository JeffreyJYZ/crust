# Lane D: precision and recall on code we did not write

Read `AGENTS.md` at the repo root. Read-only on the repo: do not edit, format or move any file under `/Users/jyz/dev/crust`. Never install, build or launch the reference apps.

## Setup

Two reference Electron projects are cloned read-only:

- `~/dev/resources/electron-reference/electron-quick-start`
- `~/dev/resources/electron-reference/electron-api-demos`

The new scanner is `scanProject` in `src/cli/migrate/scan.ts`. Run it from a scratch script in `$TMPDIR`, importing by absolute path, and delete the scratch script when done. Do not add a test file to the repo.

## What to measure

Recall is the number that decides whether this command is honest. Precision is second.

1. For each project: total findings, split by verdict (`map`, `shim`, `rewrite`), and the refusal or `not-electron` answer if that is what came back.
2. Recall: list every Electron API the project actually uses, then list which of those produced no finding. Read the source to build that list: `require("electron")` destructuring, `app.*`, `BrowserWindow` options, `webContents.*`, `session.*`, `ipcMain.*`, `ipcRenderer.*`, `dialog.*`, `shell.*`, `Menu`, `Tray`, `globalShortcut`, `dialog`, `clipboard`, `nativeImage`, `protocol`, `powerMonitor`, `autoUpdater`. Report the ratio and every missed API by name with a file:line.
3. Precision: every finding whose quoted line does not contain the API it names, or whose verdict is wrong (a `map` for something crust has no equivalent for, a `rewrite` for something that maps). One line each, with file:line.
4. Honesty: any finding that offers a `crust` target which is macOS-only while the project targets all platforms. Name it, because the report must not promise a Windows command.

## Deliverable

Final message only: the two tables, the recall ratio, the missed-API list with file:line, the false positives, and one paragraph naming the single worst failure you found.

## Rules

- `rg`, never `grep`. `fd`, never `find`. Explicit paths.
- Never launch a GUI app, never move the cursor, never `open -a`.
- One tree, no worktree.
- Report every factual error you find in this brief.

DO NOT WASTE TURNS: batch every independent call in one turn, chain dependent steps, never yield between them.
