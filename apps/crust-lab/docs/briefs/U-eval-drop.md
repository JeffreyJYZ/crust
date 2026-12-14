# Lane: drop the dev harness and drive the app with eval and drop

`crust` 0.2.57 ships `drive.drop`, `dragEnter`, `dragOver`, `dragLeave` and `drive.eval`. The app at `/Users/jyz/dev/crust/apps/crust-lab` no longer needs its dev harness.

## Do this

1. Bump the app's crust dependency to `github:JeffreyJYZ/crust#v0.2.57` and run `bun install`.
2. Delete `src/dev/harness.tsx` and its import and use in `src/App.tsx`. Nothing test-only may render in the app.
3. Rewrite `test/drive.test.ts`:
   - `drive.eval` calls `window.__crustLabRun(<fixture path>)` directly, waits for `done`, asserts the `.app`, and captures the state. Keep `__crustLabRun` defined only when `import.meta.env.DEV`.
   - `drive.dragEnter` at the panel's centre sets the drag-over ring, and `drive.dragLeave` clears it. Assert both through the element's `data-*`, not a screenshot.
   - `drive.drop` with one plain file, `[{ name: "notes.txt", type: "text/plain", base64: <a few bytes> }]`, leaves the app in its `failed` or refusal state with the "drop a folder, not a file" copy. Assert the text.
   - The `done` path still asserts it visited `building` and produced a `.app` under `.out/<name>/`.
4. Keep the real pipeline test in `e2e.ts` unchanged.

## Constraints

- The Finder directory drop stays untested; no API builds a `FileSystemDirectoryEntry`. Say so in the test file's header comment, one line.
- Do not change the visual design, `src/pipeline/**` or `vendor/`.
- Every file at or under 200 lines.

## Proof

- `bun run test:drive` raw output, every assertion line
- `bun test`, `bun run e2e`, `bun --bun vite build`
- one line proving the built bundle contains no `__crustLabRun` and no `harness`

Rules: `rg` never `grep`, `fd` never `find`, explicit paths. Never run `crust dev`, never `open -a`, never move the cursor. `crust test` with activation never is the only way to run the app, and it is allowed.

Report every factual error you find in this brief.
