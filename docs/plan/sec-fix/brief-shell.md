# Brief — shell kill escalation, output deadline, and a child env scrub

Repo `/Users/jyz/dev/crust`, branch `main`, one tree, no worktree. Do not commit, do not push, do not open a
PR, do not launch any GUI or e2e. Edit source and tests only, and write `docs/plan/sec-fix/report-shell.md`.

Three separate defects, all in the process plugins. Read each file before editing it.

## 1 — `shell.kill()` never escalates

`src/plugins/shell.ts:181` calls `record.child.kill()` once. A child that ignores `SIGTERM` survives and stays
in the registry. The sidecar path already implements the correct shape at
`src/plugins/sidecar-commands.ts:117-128` (grace period, then a forced kill), and shutdown reaping is at
`src/plugins/child-reap.ts:70`.

Reuse that pattern rather than writing a second one: escalate to `SIGKILL` after a bounded grace, and make
sure the registry entry is settled either way, so `list()` cannot keep reporting a live process that is gone.

## 2 — `shell.output()` can hang after the child exits

`src/plugins/shell.ts:128` awaits both stream readers; `src/plugins/shell-stream.ts:70-71` is where the
readers finish. When a background descendant inherits stdout or stderr the pipes never close, EOF never
arrives, and the promise never resolves. No deadline, no abort, no `destroy()` exists.

Add a bound: after the direct child exits, the output promise must settle even if a pipe is still open.
Choose the mechanism that fits the module (a deadline, an explicit reader cancel, or settling from the exit
event with the bytes captured so far) and say in the report which you chose and why. Do not truncate output
that already arrived; the fix is about settling, not about dropping data.

Also check whether the sidecar has the same shape — `src/plugins/sidecar-control.ts:88-91` leaves its
readers open after exit. It has no page-awaitable path today, so it is a hygiene fix, not a hang: do it only
if it is one line, and say so if you skip it.

## 3 — child processes inherit the runtime environment's bridge variable

`src/plugins/shell.ts:97` spawns with `{...process.env, ...plan.env}` and `src/plugins/sidecar-control.ts:70`
spawns with `process.env`. There is no scrub anywhere (`shell.ts:94-101`, `sidecar-control.ts:68-77`).

The value is set only under `crust dev` (`src/runtime-host.ts:100-102`) and is a non-seeding document token,
not the process seed (`src/vite.ts:16`), so this is defence in depth, not a boundary hole — but a child can
print it and the page can read child output (`shell.ts:121-135`, `sidecar-control.ts:84-87`).

Add one shared helper — a small `childEnv()` in its own module — that deletes the bridge token variable from
the copied environment, and use it at both spawn sites. Do not remove the write at `runtime-host.ts:102`:
the dev hand-off at `src/cli/dev/frontend.ts:21` depends on it. The helper must keep `plan.env` overlay
behaviour unchanged for the shell path, and must not mutate `process.env` itself.

## Tests

Add tests that fail today:

1. A child that traps `SIGTERM` is still gone after `kill()` returns, and no longer appears in the registry.
2. A child that exits leaving a descendant holding the pipe makes `output()` settle, with the bytes the direct
   child wrote still present.
3. A spawned child's environment does not contain `CRUST_BRIDGE_TOKEN`, for both the shell and the sidecar
   path (the sidecar test may assert against the helper if a real spawn is heavy).

`src/plugins/shell-reap.test.ts:22-24,122,132` already covers a `SIGTERM`-ignoring child at shutdown — build
on it, do not duplicate it. Name the test that would have caught each defect.

## Gate

```
bun check
bun test src/plugins/shell.test.ts src/plugins/shell-reap.test.ts src/plugins/shell-stream.test.ts src/plugins/sidecar-control.test.ts
```

Add files to that list if you touch more. Format only the files you touched.

## Rules

- `rg`/`fd` scoped to a path; no `sed`, no ad-hoc `python3`.
- One writer per file. You own `src/plugins/shell.ts`, `src/plugins/shell-*.ts`,
  `src/plugins/sidecar-control.ts`, `src/plugins/sidecar-process.ts`, a new child-env module, and those
  tests. Another lane owns `src/plugins/window*.ts`, `src/bridge/**`, `src/app-windows.ts`; a third owns
  `src/plugins/downloads.ts` and `src/platform/*/downloads.ts`. Do not touch theirs.
- No e2e, no GUI, no `probe-run`, no long-lived spawns outside tests.
- DO NOT WASTE TURNS: batch every independent call, chain dependent steps, never yield between them. Write
  the report early, then refine it.
- Reply with at most 10 lines: the escalation shape, the mechanism that settles `output()`, where the scrub
  lives, the tests added, and the gate results.
