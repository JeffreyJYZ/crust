# Lane W: make it work end to end

Read `docs/briefs/00-location.md` and `F-pipeline.md`. The pipeline and drop modules already exist and pass 20 tests; `App.tsx` still renders static mock states and nothing calls the pipeline. Your job is to connect them and prove the whole thing headlessly.

## What is wrong right now

- `src/App.tsx` has no `useState`, no `crust.invoke`, no drop handler. Every state is a mock chosen by the query param.
- `src/App.tsx` line 156 hardcodes `~/dev/apps/crust-lab/dist/Crust Lab.app`, which is the pre-move path and a lie about where the file lands.
- Work and output are `/Users/jyz/dev/crust-lab-work` and `-out`, outside the project. They belong inside it: `.work/` and `.out/` under the app, gitignored, because each project keeps its own things.

## What to build

1. **Drop.** `onDrop` reads `webkitGetAsEntry()` for the first item; if it is a file or absent, show "Drop a folder, not a file". While a drag is over the panel, the panel gets a visible state using the existing tokens, not a new colour.
2. **Choose folder.** `dialog.openPanel({ directory: true })` returns absolute paths; pass the first to the same pipeline as a path-based source. This is the path for projects too big to copy. Refuse a cancel (`paths: []`) silently.
3. **State machine.** `idle` to `scanning` on accept, `scanning` to `building` or `unsupported`, `building` to `done` or `failed`. Every transition comes from a real pipeline event, never a timer.
4. **Log.** Subscribe to `shell-output` and append lines to the `building` state, capped at the last 200 in memory and 8 shown. Stop the subscription when the run ends.
5. **Cancel.** A text button "Cancel" during `building` calls the pipeline's cancel, which kills and polls for the signal. The state goes to `idle`, not `failed`, because the user asked.
6. **Done.** Show the absolute output path returned by the pipeline, and "Show in Finder" calls `opener.revealItem`. Never hardcode a path.
7. **No page, still built.** When the dropped project has no `index.html`, the run finishes as `done` with a warning line: "Built, but the app has no window." Not a failure.
8. **Unsupported.** Electron drops show the scan counts and the first findings, plus one sentence saying the migration itself has to be done by hand. No build button.

## Headless proof, this is the deliverable that matters

Add `e2e.ts` at the project root, run by `bun run e2e`, which:

- creates a tiny static project in a temp dir: `index.html`, `style.css`, `app.js`, and a `package.json` naming it
- runs the pipeline's static path with the real ports, against `<app>/.work` and `<app>/.out`
- asserts a `.app` exists under `.out/<name>/`, its size is over 50 MiB, and no partial `.crust-app-build-*` survives
- runs it a second time over the same work dir to prove the retry clean-up works
- runs the Electron branch against a fixture Electron folder in `fixtures/electron/` and asserts the report counts come back
- prints one line per assertion, exits non-zero on any failure, and never opens a window

This is what proves the app works without me launching it. Keep the fixture small and committed.

## Config

`security.capabilities` must grant `fs`, `shell`, `dialog`, `opener`, and `app` if the app invokes a command of its own, non-empty. `fs.scope` stays `/Users/jyz`. `shell.cwdRoot` is `/Users/jyz/dev`, and `.work` is inside it.

## Gates

`bun test`, `bunx tsc --noEmit`, `bunx vite build`, `bun run e2e`, and `bunx crust doctor` with the Vite dev server up. Never launch the app.

## Rules

- `rg`, never `grep`. `fd`, never `find`. Explicit paths.
- Never launch a GUI app, never `open -a`, never move the cursor, never take focus.
- Do not change the visual design in `src/ui/**`; the tokens and layout are settled.
- Every file at or under 200 lines.
- Report every factual error you find in the briefs.

DO NOT WASTE TURNS: batch every independent call in one turn, chain dependent steps, never yield between them.
