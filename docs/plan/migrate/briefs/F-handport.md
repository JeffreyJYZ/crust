# Lane F: port one Electron app by hand

Read `AGENTS.md` at the repo root. Then run `skill crust` once. Do not edit anything under `/Users/jyz/dev/crust`.

## Job

Port `~/dev/resources/electron-reference/electron-quick-start` to a working crust app by hand, and record every transformation. This is the reference case the general migrator will later be written against, so the value is in the notes as much as the app.

## Target

- Source, read only: `~/dev/resources/electron-reference/electron-quick-start` (Electron 44, `main.js`, `preload.js`, `index.html`, `renderer.js`, a version bump on `app.whenReady`, and an IPC `ping` round trip).
- Output: `~/dev/rdm/migrate-quickstart/`, a new directory you create.
- Installed crust is 0.2.53. Use `bunx crust` or the global `crust`, never a git checkout of the framework.

## What a port must produce

- `crust.config.ts` with `app` identity, one `windows[]` entry, and `security.capabilities` plus `security.grants` for exactly the commands the page calls. Never an empty capability list, because that opens every command.
- `main.ts` with the window startup in config and any `app.command` handlers the page needs.
- `public/` carrying the original page, with the renderer's `window.electronAPI` calls rewritten to `window.crust.invoke`.
- `package.json` with `crust` as a `github:` dependency, `type: module`, and `dev`/`build` scripts. No `electron` dependency.

## Notes file

Write `~/dev/rdm/migrate-quickstart/NOTES.md`: one table row per transformation.

```
electron source                    -> crust target                     note
main.js:7  new BrowserWindow({...}) -> windows[0] in crust.config.ts    size and title carried over
```

Include the rows where the mapping was not obvious, and a short section on what you could NOT carry over and why. That section is the honest part and the migrator will encode it.

## Verify without launching

- `bunx crust doctor` inside the new directory must pass.
- `bunx crust build` may be run to prove the app compiles. Never open the built app.
- Never run `bun install electron`, never add Electron as a dependency anywhere, never build the reference clone.

## Rules

- `rg`, never `grep`. `fd`, never `find`. Explicit paths.
- Never launch a GUI app, never `open -a`, never move the cursor, never take focus. A `crust build` is allowed, `open dist/*.app` is not.
- Do not modify the reference clone. It is read-only.
- Report every factual error you find in this brief.

DO NOT WASTE TURNS: batch every independent call in one turn, chain dependent steps, never yield between them.
