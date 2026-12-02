# Fixes — process plugins (shell, sidecar, pty, downloads, child-env)

Two rounds on `batch/a`. Round one fixed the six findings from `process.md`; round two attacks those
fixes, and records three that were wrong or incomplete. Every fix has a test that was run against the
unfixed tree first (red) and then against the fix (green); the table names that test.

## Round one — the six originals

| Finding | Fixed | Proven by | What changed |
| --- | --- | --- | --- |
| P1-1 drain duplicates the final unterminated line | yes | `shell-emit.test.ts` › a write with no trailing newline is answered once, not twice | `drain()` clears `partial` when it flushes it at EOF, so the settle callback finds nothing to emit twice. Before: `stdout === "abc\nabc"`, two events. |
| P1-2 the quiet window cancels a live writer | yes, then corrected by C-1 | `shell-slow-writer.test.ts` › keeps every row at 50, 150 and 200 ms gaps | `Quiet` gained `exited()`: no window is armed while the direct child runs. Before: 1 of 10 rows at 150 and 200 ms. The 750 ms window this first shipped with was still wrong — see C-1. |
| P1-3 kill reports false and leaves descendants | yes | `shell-kill.test.ts` › kill reaches the group after the leader has exited | `shell.kill` and `sidecar.kill` short-circuit on `finished(child) && !groupAlive(child)`, the same condition the escalation timer already used. Before: `killed:false` with the daemon alive. |
| P2-1 the cap evicts a receipt a caller holds | yes, bound stated in C-5 | `downloads-receipt.test.ts` › both cases | A settled row read by `list()` or `cancel` is marked `observed`; `prune()` caps unread and read rows apart. Before: `dl-1` gone from `list()`, `cancel` threw `no download "dl-1"`. |
| P2-2 the sidecar ring emits the wrong window | yes, then corrected by C-2 | `sidecar.test.ts` › a burst past the emit budget ends with one named truncation | The ring no longer silently suppresses an evicted line; the sink has an explicit budget and one `sidecar-truncated` event naming what did not fit. |
| P2-3 the secret filter is case-sensitive | yes | `child-env.test.ts`, `child-env-passthrough.test.ts` | `isChildSecret()` folds case once and is used by `childEnv` (both the allowlist loop and the overlay) and by `validateEnvPassthrough`; `LOGNAME`, `SSH_AUTH_SOCK`, `USERPROFILE` joined the base list. Before: `crust_bridge_token` passed. |

### Expectation changed on purpose

`sidecar.test.ts` asserted 500 events for 600 lines, first `n-0`, last `n-499`. That encoded the
truncation P2-2 describes. The contract now asserted is the budget **plus** a notice: 500
`sidecar-stdout` events and one `sidecar-truncated` carrying `emitted: 500, dropped: 100`. A prefix
that stops without saying so is the defect; a bounded stream that says so is not.

## Round two — attacking my own fixes

Sibling repro numbers are quoted beside mine so the next reader can re-run either.

### C-1 — the window fix moved the truncation, and the sidecar never got it (fixed)

| repro | before | after |
| --- | --- | --- |
| leader exits, descendant writes 20 rows @150 ms — sibling | 13 / 20 (cut at 2012 ms) | 20 / 20 |
| same @200 ms — sibling | 10 / 20 | 20 / 20 |
| sidecar, 150 ms flush, 8 rows — sibling | 1 / 8 | 8 / 8 |
| live child, 20 rows @150 ms — mine | 20 / 20 (never affected) | 20 / 20 |
| live child, 20 rows @99 ms — mine | 20 / 20 | 20 / 20 |

The 2 s ceiling, not the window, was the deciding number: 150 ms × 20 = 3 s. There is now **no
default ceiling** (`OUTPUT_MAX_MS = undefined`) and the ceiling applies only to the post-exit drain;
`createQuiet` arms nothing while the child runs. `SIDECAR_DRAIN_QUIET_MS` and
`SIDECAR_DRAIN_CEILING_MS` are now *the same constants* re-exported, so one helper serves both
plugins and they cannot drift again. A caller that still wants a bound passes `drainCeilingMs`, and
`Quiet.truncated()` reports whether it fired. Proven by `shell-slow-writer.test.ts` (including a
3 s run) and `sidecar-slow-writer.test.ts`.

### C-2 — the shell sink stopped at line 500 (fixed)

`shell-spawn.ts` passed no `emitEvicted`, so a `shell-output` subscriber got `r-1…r-500` while the
ring held `r-201…r-700` — the sibling's repro. Emitting all 700 would delete the flood guard the ring
exists for, so the contract is now explicit: a **500-line emit budget** (`SHELL_EMIT_LINES`), the
evicted line counted rather than suppressed, and one `shell-truncated` event with `emitted` and
`dropped`. Proven by `shell-emit.test.ts` › *a sink keeps emitting past the ring* (700 in → 500
events, last `r-500`, `dropped: 200`, ring holds `r-201…r-700`).

### C-6 — no per-call timeout (fixed)

A child blocked reading `stdin: "pipe"` (`cat`) made `output()` wait forever. `output` now takes
`timeoutMs`, the plugin takes `outputTimeoutMs`, and the default is `OUTPUT_CALL_MS = 5000`. The
answer carries `timedOut: true` plus whatever reached the ring, and **neither wait cancels
anything**: the process keeps running and `list()` still names it. Proven by
`shell-timeout.test.ts` (3 cases: explicit bound, default bound, bytes written before the bound).

### C-4 — `pty` bounded only dead terminals (fixed)

`prune()` returned early while `size <= 64` and past it deleted only closed/dead rows, so 200 opens
were 200 live terminals and subprocesses. `MAX_LIVE_TERMINALS = 32` now refuses `open` by name with
`terminal-limit`, independent of dead-row pruning; `close` frees a slot. Proven by
`pty-limit.test.ts`, driven through an **injected backend** — a real pty per open put 32 subprocesses
into the process-wide reap set and raced the real-pty suite, which is a property of the test, not the
cap.

### C-5 — read receipts are capped at 1024, and what happens at the cap (stated, not hidden)

Past `MAX_HELD_DOWNLOADS` the **oldest read row is evicted**, in insertion order, so a caller holding a
very old id can still lose it. Two changes make that honest rather than silent: `prune()` answers how
many rows it dropped, and the plugin emits `downloads-forgotten` with `{ evicted, held }` so a page
can tell a receipt it holds is gone. The realistic case is safe (a caller reads one row, 69 later
finds do not touch it); `list()` still marks *every* row read, so a caller that lists often fills the
held population fastest, which the event now reports.

### C-3 — duplicate destination path (fixed)

`uniquePath` reserves a name for the delegate's ASK, but the plugin stored whatever `text` the adapter
reported, so two rows could share one `path` and the second download became unreachable. The finish
handler now refuses a path another finished row already claims: `status: "failed"`,
`error: "duplicate-destination: <path>"`, partial removed, `download:failed` emitted. Proven by
`downloads-duplicate.test.ts` (red before: 2 distinct paths expected, 1 received).

### C-8 — no `restart`, and `spawn` of a live name is allowed (not a defect)

Two `spawn` calls for one name producing `sidecar-1` and `sidecar-2` is a feature: a page may want
two, and `list()` names both. The missing `restart` is a convenience, and a page already has
`kill` then `spawn`; adding an asynchronous "restart" would hide the group-teardown race the audit
names rather than expose it. Nothing changed, by decision.

### C-9 — `spawn ok:true` proves nothing about exec (not a defect here, and my guard was dead code)

I first added a 100 ms liveness proof, then measured that both failure shapes die inside `Bun.spawn`
before a pid exists: a file with no execute bit answers `EACCES … posix_spawn` and a bad interpreter
line answers `ENOENT`, both as the existing typed `sidecar-missing`. So `ok: true` on this platform
already means "it exec'd", and the guard could never fire — removed as dead code. What remains true is
that a binary which exec's and exits immediately reports `ok: true` then `sidecar-exit`, which is the
correct answer for a daemon that crashed. Proven by `sidecar-exec.test.ts` (3 cases pin all three
shapes).

## Continued — the hunt's own questions

### `envPassthrough` as an attack surface

All five shapes are proven safe by `child-env-passthrough.test.ts`; none was a live hole, and the
reason each is safe is worth recording because two were one refactor away from being holes.

| shape | result |
| --- | --- |
| a case-variant of a secret (`crust_bridge_token`) | refused, in the allowlist loop **and** the overlay; `printenv` from a real child has **no line containing the token** |
| a name that expands (`CRUST_PS_EXPAND="$HOME:${PATH}:\`id\`"`) | copied verbatim; a value is data, never a command line, and no shell is ever invoked |
| a value with a newline | copied verbatim, newline intact |
| an empty value | copied as present-and-empty, so a child can distinguish unset from empty |
| 500-name list + a 100 KB value | every entry either present or absent as the runtime has it; nothing truncated |

The filter holds because it runs *after* the overlay and the passthrough, and because the fold is
case-only: `NAME + " "` is deliberately **not** treated as `NAME`, so folding cannot be used to
widen the match.

### The secret filter through every path that builds an env

Four callers of `childEnv`: `shell-spawn.ts:52` (page overlay + passthrough),
`sidecar-control.ts:98` (passthrough only), `pty.ts` → `pty-open.ts` (the `TERM` overlay +
passthrough), plus tests. All three real paths go through the one `childEnv`, so the fold and the
base list apply identically; there is no second filter to keep in step. `validateEnvPassthrough` uses
the same `isChildSecret`, so a config cannot name a secret the runtime would drop.

### Every deadline in these plugins, after the changes

| deadline | value | enforced | what the caller holds when it fires |
| --- | --- | --- | --- |
| `OUTPUT_QUIET_MS` | 750 ms | post-exit only | partial line flushed, reader cancelled, ring holds what arrived |
| `OUTPUT_MAX_MS` | **none by default** | only if `drainCeilingMs` is passed | `Quiet.truncated()` is true, so the stream says it is incomplete |
| `SIDECAR_DRAIN_QUIET_MS` | 750 ms | post-exit only | same as shell: one shared constant |
| `SIDECAR_DRAIN_CEILING_MS` | **none by default** | only if passed | same |
| `KILL_GRACE_MS` | 2000 ms | yes, `SIGKILL` after | record kept until the group is gone |
| `OUTPUT_CALL_MS` | 5000 ms | yes, per `output` call | `timedOut: true`, process untouched and still listed |
| `MAX_LIVE_TERMINALS` | 32 | yes, refuses `open` | `terminal-limit` naming the cap |
| `MAX_RECORDS` (pty) | 64 | dead rows only | a closed handle answers `terminal-closed` until pruned |
| `MAX_FINISHED_DOWNLOADS` / `MAX_HELD_DOWNLOADS` | 64 / 1024 | yes | `downloads-forgotten` names how many went |
| downloads `start`/`cancel` | — | **none** | the native await; a stuck WebKit call is still the page's to race |

The two "none" rows are deliberate. Downloads has no per-call bound because the adapter contract is
synchronous-then-awaited and a made-up timeout would report a slow save as a failure; the shell's
`output` now has one, which was the actual unbounded wait.

### Spawn failure, all five shapes, and what the page is told

Probe: `createShellPlugin` with each program allowlisted, then `spawn` then `output`.

| shape | answer |
| --- | --- |
| binary missing | `spawn-failed`, `"./nope" resolves to …, which does not exist` |
| not executable (`0644`) | `spawn-failed`, `EACCES: permission denied, posix_spawn '…'` |
| exec denied / bad interpreter | `spawn-failed`, `ENOENT … posix_spawn '…'` (the kernel reports the interpreter) |
| garbage binary | `spawn-failed`, `ENOEXEC: unknown error, posix_spawn '…'` |
| immediately exiting | `ok: true`, then `exitCode` in `output()`; a very short run is still a real run |

Every failure is typed and names the resolved path, so a page can show it. There is no shape where
`ok: true` is handed out for a process that never existed.

## Files

- `src/plugins/shell-stream.ts`, `shell-quiet.ts`, `shell.ts`, `shell-spawn.ts`, `shell-output-wait.ts` (new)
- `src/plugins/sidecar.test.ts`, `sidecar-control.ts`, `sidecar-commands.ts`, `sidecar-process.ts`
- `src/plugins/pty.ts`, `pty-open.ts` (new), `pty-types.ts`
- `src/plugins/downloads.ts`, `downloads-queue.ts`, `downloads-partial.ts` (new),
  `downloads-sink.ts` (new), `downloads-types.ts`
- `src/plugins/child-env.ts`, `src/config/validate-env-passthrough.ts`

New suites, split because the originals were at the 200-line cap: `shell-emit.test.ts`,
`shell-slow-writer.test.ts`, `shell-timeout.test.ts`, `sidecar-slow-writer.test.ts`,
`sidecar-exec.test.ts`, `downloads-receipt.test.ts`, `downloads-duplicate.test.ts`,
`pty-limit.test.ts`, `child-env-passthrough.test.ts`.

`bun test src/plugins src/config` = 1286 pass, 0 fail. `bun check` is clean for every file this round
touched; the type errors it still prints are in `platform/darwin`, `platform/windows` and
`bridge/client` files that other lanes are editing in this shared tree, and the same set is present
with my work stashed.

## Pre-existing type errors — evidence

With my changes stashed (`git stash push -- src/plugins src/config`, then `bun check`), the tree
reports the same five errors in the same five places, none of them a file this round touched:
`src/platform/darwin/completion-isolation.test.ts:62` (TS2739),
`find-isolation.test.ts:22` (TS2739), `webview-target-fixture.ts:73` (TS2739),
`src/platform/windows/webview-bind-failure.test.ts:147` (TS2741) and `:154/:158/:162/:166` (TS2339,
four call sites of one missing method). Restored with `git stash pop`, and `bun check` on my files
still prints nothing for `src/plugins/**` or `src/config/**`.
