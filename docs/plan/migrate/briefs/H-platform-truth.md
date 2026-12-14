# Lane H: two false platform claims in the shipped report

Read `AGENTS.md` at the repo root. Then run `skill crust` once.

`crust migrate --check` shipped in 0.2.54 with two claims that are wrong, both of the exact class the command exists to prevent. They were found by running the installed binary against the reference clones, so they are live.

## Defect 1: a working command is reported as partial

Output from `src/cli/migrate/support.ts` today:

```
window.list    darwin=real win32=partial linux=real
window.create  darwin=real win32=partial linux=real
window.capture darwin=real win32=none    linux=real
```

`window.create` and `window.list` work on Windows. They report `partial` only because a sibling command in the same namespace, `window.capture`, refuses there. The report then prints "darwin/linux only, partial on win" for `BrowserWindow.getAllWindows`, which is false and is the single worst thing this command can do.

`partial` must describe the command, not its namespace. A command that works everywhere is `real` everywhere, even when a sibling refuses. `commandSupport()` currently returns `{"works":[],"refuses":[]}` for `window.list`, so whatever consumes it is not reading the same truth.

## Defect 2: startup page loading maps to a macOS-only command

The installed scanner says:

```
main.js:16   map  BrowserWindow.loadFile  navigation.loadUrl, darwin only
main.js:36   map  BrowserWindow.loadURL   navigation.loadUrl, darwin only
```

`loadFile` and a startup `loadURL` are how an Electron app loads its own page. The crust equivalent is the config window URL, `crust.config.ts` `windows[].url`, which is cross-platform. `navigation.loadUrl` is a runtime navigation command and it is genuinely darwin only, so the report is telling a user that the most basic operation in the port requires a macOS-only API. The hand port in `~/dev/rdm/migrate-quickstart` proves the correct mapping: `loadFile('index.html')` became `windows[0].url: "/"`.

Fix the mapping so a startup load points at `windows[].url` and carries no platform column. Only a runtime navigation stays `navigation.loadUrl`, and only that one is darwin only.

## What to change

- `src/cli/migrate/support.ts`: per-command truth. Keep `partial` for a command that is itself only partly implemented, and never for a sibling's refusal.
- `src/cli/migrate/rules.ts` and `rules-extra.ts`: the startup load mapping.
- `src/cli/migrate/report.ts`: if a config target needs a third `target` kind to avoid a platform column, add `"config"` rather than calling config a backend API. Keep the rule that only a bridge command gets a platform column.
- `src/cli/cli-contract-rows.ts` only if the report text changes shape.

## Proof that would have caught both

- `supports("window", "create", "win32") === "real"` and `supports("window", "capture", "win32") === "none"`, asserted for all three platforms.
- A scan of the quick-start fixture where the `loadFile` finding names `windows[].url` and its rendered line contains neither `darwin` nor `navigation`.
- The api-demos clone is available read-only at `~/dev/resources/electron-reference/electron-api-demos`; run the built command against it and paste the before and after first ten lines in your report, because that is where a wrong platform claim becomes visible.

## Gates

`bun check`, `bun test src/cli/migrate`, `bun run test`, `bun run check:lines`, `bun run skill:check`.

## Rules

- `rg`, never `grep`. `fd`, never `find`. Explicit paths.
- Never launch a GUI app, never move the cursor, never `open -a`.
- One tree, no worktree.
- Never run `bun fmt` without a path list; format only the files you changed.
- Report every factual error you find in this brief.
