# Lane I: a third wrong platform claim, and one call site reported twice

Read `AGENTS.md` at the repo root. Then run `skill crust` once.

This runs against the installed `0.2.55`, after the last fix, so both of these are still live.

## Defect 1: creating a window at a URL is claimed to be macOS only

All seven darwin-only rows in api-demos are the same shape: the page constructs a `BrowserWindow` and calls `loadURL` on it.

```
renderer-process/windows/create-window.js:11        BrowserWindow.loadURL  navigation.loadUrl, darwin only
renderer-process/windows/manage-window.js:14        BrowserWindow.loadURL  navigation.loadUrl, darwin only
renderer-process/windows/using-window-events.js:31  BrowserWindow.loadURL  navigation.loadUrl, darwin only
renderer-process/windows/frameless-window.js:11     BrowserWindow.loadURL  navigation.loadUrl, darwin only
renderer-process/windows/process-crash.js:31        BrowserWindow.loadURL  navigation.loadUrl, darwin only
renderer-process/windows/process-hang.js:31         BrowserWindow.loadURL  navigation.loadUrl, darwin only
renderer-process/communication/invisible-msg.js:19  BrowserWindow.loadURL  navigation.loadUrl, darwin only
```

A window created and then pointed at a URL is `window.create` with a `url`, which works on darwin, Windows and Linux. `navigation.loadUrl` is for navigating a window that already exists, and only that is darwin only. So the report turns a cross-platform feature into a macOS-only one, which is the same lie as the last release, one layer down.

Required: when the receiver is a `BrowserWindow` constructed in the same file, `loadURL` maps to `window.create` with the URL, and carries all three platforms. When the receiver is a window that already existed (a parameter, a module-level handle that is never constructed here), it stays `navigation.loadUrl`. When the receiver cannot be decided, emit a `shim` that names both options rather than a confident darwin-only claim.

## Defect 2: one call site is reported twice

```
create-window.js:11   shim  loadURL  loadURL file URL not resolved statically; 13 source files not collected
create-window.js:11   map   BrowserWindow.loadURL  navigation.loadUrl, darwin only
main.js:81            (also twice)
```

A site whose target cannot be resolved emits a shim, and the same site also emits a map. Two rows for one line, with different verdicts, is worse than either alone: the reader cannot tell which one to act on.

Required: one row per call site. When a site produces both, the more specific finding wins, and a shim that says the target could not be resolved must not sit beside a map that pretends it was.

## Assertions

- `crust migrate --check ~/dev/resources/electron-reference/electron-api-demos` has zero rows matching `loadURL.*darwin`, because every one of the seven is a window created at that site.
- That same scan reports no call site twice: group rows by `file:line` and assert no group has more than one member.
- The quick-start fixture still maps `loadFile` to `windows[].url`, and a real runtime navigation of an existing window still says `navigation.loadUrl, darwin only`, asserted in a fixture so the honest case cannot be lost while fixing the dishonest one.

## Files

Inside `src/cli/migrate/`. Add a fixture for both the created-at-a-URL case and the existing-window navigation case.

## Gates

`bun check`, `bun test src/cli/migrate`, `bun run test`, `bun run check:lines`, `bun run skill:check`.

## Rules

- `rg`, never `grep`. `fd`, never `find`. Explicit paths.
- Never launch a GUI app, never move the cursor, never `open -a`.
- One tree, no worktree.
- Never run `bun fmt` without a path list; format only the files you changed.
- Report every factual error you find in this brief.
