# Lane C: find an Electron app worth porting

Read `AGENTS.md` at the repo root.

## Job

Read-only recon. Find Electron projects already on this machine that we could port by hand as the reference case for `crust migrate`. Report them ranked. Write no files, change nothing, build nothing.

## Where to look

- `~/dev` only, bounded: `fd -d 4 -t f '^package.json$' ~/dev` and keep the ones whose dependencies or devDependencies name `electron`, `electron-builder`, `@electron-forge` or `electron-updater`.
- Also check `/Applications` for Electron-bundled apps, but only to name them: a packaged `.app` is not a port source unless its source project is somewhere under `~/dev`.
- Never scan `/`, never `~` at depth, never `node_modules` inside a candidate.

## What to report per candidate

One short block:

```
path            ~/dev/...
electron        version from package.json
main            the main entry relative path
windows         how many BrowserWindow constructions, and whether any is created at runtime
preload         yes/no, and whether it exposes more than thin invoke wrappers
ipc             how many ipcMain.handle channels, and whether any webContents.send push exists
renderer        plain html, vite, next, react, vue, svelte, sveltekit
session         whether any window sets partition, session, or webRequest
node-in-page    nodeIntegration or require() in renderer code
native          native modules in deps (better-sqlite3, keytar, node-pty, sharp, ...)
port size       small / medium / large, with the one reason
```

Rank by `port size` ascending, then by how few `rewrite`-class features it uses. The best reference case is a small app that is mostly request/response IPC with a plain renderer, because it exercises the codemod's main path and nothing exotic.

## Reading rules

- `rg` and `fd`, explicit paths, never from `/` or `~`.
- Never run `bun install`, `npm`, or any build in a candidate. Reading a manifest and a main file is the whole job.
- Never launch an app, never `open -a`, never move the cursor.
- A candidate inside `node_modules` or a vendored copy is not a port source; drop it and say so in one line.

## Deliverable

Final message only, no file: the ranked blocks, then two lines naming the single best reference case and why, and naming every candidate you rejected with one clause.

DO NOT WASTE TURNS: batch every independent call in one turn, chain dependent steps, never yield between them.
