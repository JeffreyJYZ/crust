# Lane T: drive the app with crust's own test surface

Read `docs/briefs/00-location.md` and `W-wire.md` first. Then read the installed test client at `node_modules/crust/src/test/` and the testing reference in `node_modules/crust/docs` if present, to learn the exact API rather than guessing.

## What is unproven

The app has never been driven. Its pipeline is covered by `e2e.ts` with fakes and real commands, but nothing has ever clicked it, dropped on it, or watched its state machine run through the bridge in a real window.

Crust ships exactly that: `crust test [file]` runs a script with `drive` and `capture` injected, drives the page, and hands back evidence. Use it.

## The one thing that cannot be faked, and must be said

An OS folder drop cannot be synthesised. A page can build a `DataTransfer` with `File` objects, but no API creates a `FileSystemDirectoryEntry`, so `webkitGetAsEntry()` for a directory only ever comes from a real Finder drag. Do not pretend otherwise in the test, in the README or in your report.

What can be driven is everything after the drop, because a drop and the "Choose folder…" button must both end in the same function. So:

1. Add a small test seam to `src/App.tsx`: a function the drop handler and the folder picker both call, taking an absolute path, and expose it as `window.__crustLabRun` only when `import.meta.env.DEV` is true. Production must not define it.
2. Write `test/drive.test.ts`, run by `crust test test/drive.test.ts`, which:
   - starts the app, waits for the idle copy
   - drives the drag-over state with `drive` and asserts the drop zone visibly reacts, if `drive` can dispatch drag events at all; if it cannot, say so and prove it with a synthetic `DragEvent` evaluated in the page instead
   - calls the seam with a fixture directory that `crust test` can reach, and waits for `done`
   - asserts the state visited `building`, that at least three log lines appeared, and that a `.app` exists under `.out/<name>/`
   - takes a `capture` at `done`
3. Add a `test:drive` script to `package.json`.

The fixture is a tiny static project committed under `test/fixtures/`. Keep it three files.

## Rules that matter here

- The app under `crust test` must not activate or take focus. Under the test runner activation is `never` by default; if the app's config overrides it, remove the override.
- Never run `crust dev`, never `open -a`, never move the cursor.
- The test must fail loudly if the build did not happen, not pass on a timeout.
- Every file at or under 200 lines.
- Report the exact `crust test` output line by line, and one sentence on what remains untested: the Finder gesture itself.

## Gates

`bun test`, `bun run e2e`, `bun --bun vite build`, and `bun run test:drive` all pass. Paste the raw output of the last one.

DO NOT WASTE TURNS: batch every independent call in one turn, chain dependent steps, never yield between them.
