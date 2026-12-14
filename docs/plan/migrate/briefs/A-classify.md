# Lane A: classify an Electron project

Read `AGENTS.md` at the repo root. Then run `skill crust` once, because you are working in crust's own codebase.

## Job

Write the classification core of a new `crust migrate --check` command. It reads an Electron project and reports, per call site, whether it maps to crust, needs a shim, or must be rewritten. It writes nothing to the target project and does not run the target.

## You own these files, and only these

- `src/cli/migrate/scan.ts`
- `src/cli/migrate/project.ts`
- `src/cli/migrate/fixtures/**` (small Electron fixture projects, as text)
- the matching `*.test.ts` files beside them

Do not touch `src/cli/index.ts`, `src/cli/util.ts`, `src/cli/scaffold.ts`, any file under `src/plugins/`, any file under `site/`, or `docs/`. Another lane owns the CLI wiring and a third owns the support table.

## Contract to implement

```ts
export type Verdict = "map" | "shim" | "rewrite";

export interface Finding {
	file: string;          // path relative to the project dir
	line: number;          // 1-based
	snippet: string;       // at most 120 chars, the exact source line trimmed
	electron: string;      // e.g. "ipcMain.handle", "webPreferences.nodeIntegration"
	verdict: Verdict;
	reason: string;        // one clause, no marketing
	crust?: string;        // the target to suggest, only for verdict "map"
}

export interface ScanResult {
	kind: "electron" | "not-electron" | "refused";
	refusal?: string;      // present when kind is "refused"
	main?: string;         // relative path of the Electron main entry
	findings: Finding[];
}

export async function scanProject(dir: string): Promise<ScanResult>;
```

`scanProject` must never throw for a bad target: everything becomes a `refused` result with a one-clause reason.

## Refusals it must produce

- no `package.json`, or no `main` in it
- `main` resolves to a build artefact under `dist/`, `out/` or `.webpack/`
- a `crust.config.ts` already exists in the target
- the project names no electron dependency and its `main` file never imports `electron`

## Verdict rules

Use the mapping already agreed, do not invent new targets:

- `map`: request/response IPC (`ipcMain.handle`, `ipcRenderer.invoke`), `BrowserWindow` startup options, `app` lifecycle events, `shell.openExternal` to `opener.openUrl`, `clipboard`, `dialog.showOpenDialog` and `showSaveDialog`, `Notification`, `Tray`, `Menu`, `globalShortcut`, `screen`, `powerMonitor`, `autoUpdater`, `safeStorage`, `app.getPath`.
- `shim`: per-window `session` or `partition`, `webRequest` header rewriting, `printToPDF`, `setZoomFactor`, `dialog.showMessageBox`, `protocol.register*`, `nativeImage`, `ipcRenderer.sendSync`, `MessagePort`, `BrowserView` or `WebContentsView`, `executeJavaScript` in production.
- `rewrite`: `nodeIntegration` or `require()` in the renderer, `remote`, `webContents.debugger` CDP, `app.commandLine` switches, `session.setCertificateVerifyProof`, Chrome extensions, anything inspecting or killing renderer processes.

Detect by reading the main file, the preload and the renderer sources, not by grepping the whole tree for the word electron. One finding per call site, with its real line.

## How to parse

Use whatever the repo already has. If there is no TS or JS parser dependency, a line-based scanner is acceptable for this version, but every finding must then carry a confidence the caller can print, and the brief for the renderer lane may quote it. Do not add a dependency without reporting first and waiting.

## Proof

- a fixture Electron app that yields at least one finding of each verdict and one refusal of each class
- every refusal asserted by its exact reason
- a fixture with no Electron yields `kind: "not-electron"`, not a throw

Commands: `bun check`, `bun test src/cli/migrate`, `bun run check:lines`. Every file at or under 200 lines; split rather than trim.

## Rules that bite here

- `rg`, never `grep`. `fd`, never `find`. Always with an explicit path, never from `/` or `~`.
- Never launch a GUI app, never move the cursor, never `open -a`. Nothing here needs a window.
- One tree, no worktree. Shared checkout, disjoint files.
- Report every factual error you find in this brief.

DO NOT WASTE TURNS: batch every independent call in one turn, chain dependent steps, never yield between them.
