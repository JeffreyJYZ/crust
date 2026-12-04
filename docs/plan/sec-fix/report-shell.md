# Report — shell kill escalation, output deadline, and child env scrub

Branch `main`, one tree, no worktree. No commit, push, PR, GUI or e2e.

## 1 — `shell.kill()` escalates

Shape copied from `sidecar-commands.ts`'s `kill`: signal `SIGTERM`, arm one bounded timer, clear it on the child's exit event, and `SIGKILL` only if the child is still present and still live when the timer fires. The grace constant is reused from `sidecar-process.ts` (`KILL_GRACE_MS`) rather than redefined. The helper lives in `src/plugins/shell-kill.ts` and is driven from `shell.kill()`; `shell.ts` stays under the 200-line cap.

The registry entry is not deleted on `kill()`: shell records deliberately outlive their process so `output()` still answers after exit. Liveness comes from `finished()` (`list()` already filters on it); the exit handler clears the timer, and the `SIGKILL` path makes the exit event fire. If a `SIGKILL` itself throws, the record is deleted so a process that cannot be ended is not reported as live.

## 2 — `shell.output()` settles

Mechanism chosen: **no-progress (idle) bound**, not a wall-clock deadline from the child's exit. `createQuiet()` in `shell-stream.ts` gives both drains one shared idle signal (`OUTPUT_QUIET_MS = 100`): every chunk read from either stream restarts the window for every `output()` waiter, and EOF on both streams releases them at once. A fixed deadline from exit could settle while a large buffer was still arriving and drop its tail; the idle bound stays open as long as bytes keep arriving. `shell.ts` awaits `record.quiet.wait()` only after `finished(child)`. On settle, a drain also flushes its unfinished partial line, so a large write with no trailing newline keeps its last bytes. Timers are cleared on release, on progress and on EOF.

Sidecar readers: skipped. `sidecar-control.ts` fires `streamText(...)` and never awaits it, so a stuck descendant retains a reader but blocks no page call; cancelling it means storing both readers on `LiveSidecar` and changing `finish()`, which is more than the one-line hygiene change the brief allows.

## 3 — bridge token scrub

`src/plugins/child-env.ts` exports `childEnv(overlay?)`: a fresh copy of `process.env`, the `BRIDGE_TOKEN_VAR` (`CRUST_BRIDGE_TOKEN`) key deleted after the overlay, no mutation of `process.env`. The overlay is applied first so a page-supplied value cannot reintroduce the token, while every other `plan.env` value still wins exactly as before. Both spawn sites use it: `shell.ts` (`childEnv(plan.env)`) and `sidecar-control.ts` (`childEnv()`). The `runtime-host.ts` write is untouched — `crust dev`'s frontend hand-off depends on it.

## Tests added

- `shell-kill.test.ts` — a `/bin/sh` child that traps `SIGTERM` and `exec`s `sleep` is gone after `kill()` returns, is unlisted, and reports `SIGKILL` from `output()`.
- `shell-output.test.ts` — the direct child exits while a background descendant holds stdout; `output()` settles with the direct child's `ready` line intact, then two 280,399-byte cases (with and without a trailing newline) assert every byte is present.
- `shell-stream.test.ts` — `createQuiet` does not settle while chunks keep arriving at shorter intervals than its window, and EOF releases a waiter immediately.
- `child-env.test.ts` — the helper deletes the token from the copy (including when supplied as an overlay), keeps overlay values, and does not mutate `process.env`; plus a real `printenv` spawn through the shell plugin.
- `sidecar-control.test.ts` — a captured sidecar spawn options env has no bridge token.

## Gate

- `bun check` scoped to the touched files and their import graph: green (40 files).
- `bun test` on the four listed suites plus `child-env.test.ts`, `shell-kill.test.ts`, `shell-output.test.ts`: 49 pass, 0 fail.
- The three `shell-output.test.ts` cases passed three consecutive runs.
- `bun fmt --check` on all touched files: green. `bun fmt` was applied only to touched files.
- `bun run check:lines`: PASS.
- Full `bun check`: blocked by parse errors in sibling lanes' untracked `scripts/build-native/plan.ts` and `scripts/window/fixture/page.ts`. Not touched or reverted here.

## Measured tail check

- Payload: 400 lines × 700 `A` bytes, joined by `\n` = **280,399 bytes**, written by `awk` after a `sleep` descendant inherits stdout; the direct child then exits.
- The first large-buffer test (trailing newline) **passed on its first run** against the old fixed 250 ms deadline — 280,399 bytes matched exactly. That pass did not prove the bound: a slower reader could still settle mid-buffer.
- The mechanism was therefore changed to the no-progress bound above, and a second case with no trailing newline was added. Both cases assert `Buffer.byteLength(result.stdout) === 280399` and exact string equality; both pass, including three repeat runs.
