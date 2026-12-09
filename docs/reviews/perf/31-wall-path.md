# Wall path: where the app arm's extra wall actually goes

The boot work removed CPU and the CPU instrument showed 16.6 ms less paired CPU while the budget
moved 0.9 ms of wall. This investigation looked for synchronous launch work that costs wall but
little CPU. It found no such cost large enough to change the number, and it records why each
candidate is either small, already rejected, or protected by an ordering a caller depends on.

Every reading below is on `perf/boot-modules` at `4aa4c12a`, the tree this branch starts from.

## The reference reading on this tree

| instrument | rounds | load | reading |
|---|---:|---:|---|
| CPU attribution | 5 pairs | 4.37 | paired wall +8.81 ms, paired CPU +22.74 ms |
| budget | 5 | 4.12 | `appOverheadP50` 28.14 ms, p95 38.19 ms |
| budget segments | 5 | 4.12 | floor to webview 2.75, webview to bridge -1.32, bridge to primed 6.02, primed to app 1.69 |

The CPU instrument's per-round app minus floor wall was -2.40, +8.81, +30.91, +14.47, +4.62 ms:
a spread of 33 ms around an 8.8 ms median. Both instruments ran through `probe-run` with
`STARTUP_BUDGET_MAX_LOAD=10`.

## How the stages were measured

Two temporary instruments, both reverted before the gate and absent from this branch:

1. A wall plus rusage trace at each launch boundary (`CRUST_LAUNCH_TRACE=<file>`), reading
   `proc_pid_rusage` beside `performance.now()`. Wall minus CPU is the waiting in that stage.
2. The shim's own native marks, already shipped for the probe, enabled with
   `CRUST_STARTUP_PROBE_OCCLUSION=1 CRUST_TEST=1`. They place `NSApplicationLoad`, window and
   webview creation, `-loadRequest:` and the menu install on the process timeline.

Stage medians from five traced launches at load 2.8 to 3.4. Wall is milliseconds, wait is wall
minus the process's own CPU, and only stages where wall outruns CPU are listed.

| stage | file | wall | own CPU | wait |
|---|---|---:|---:|---:|
| `NSApplicationLoad` | `src/platform/darwin/appkit.ts:21` | 48.8 to 53.9 | 22.7 to 23.5 | 26.6 to 29.4 |
| first pump tick | `src/platform/darwin/pump.ts:174-179` | 13.5 to 18.1 | 6.8 to 7.2 | 6.7 to 10.9 |
| webview create | `src/platform/darwin/window-create.ts:86-103` | 20.4 to 25.2 | 14.6 to 15.8 | 5.8 to 9.4 |
| finish launch and raise | `src/platform/darwin/window-create.ts:177-187` | 18.9 to 22.1 | 12.4 to 13.6 | 6.2 to 8.5 |
| deep-link install | `src/app-loop.ts:146-171` | 1.9 to 7.1 | 1.9 to 3.6 | 0 to 3.5 |
| crash guard spawn | `src/runtime-crash-guard.ts:118-137` | 0.22 to 0.50 | equal | 0 |

`NSApplicationLoad`, the webview create and the finish launch are the floor's work too: the bare
arm calls `NSApplicationLoad()` at `scripts/perf/startup-bare.c:53` and builds the same window and
webview. They cancel in the paired difference.

## Candidates that looked like waiting, and what they measure

- **Crash guard spawn, `src/runtime-crash-guard.ts:118-137`.** The stage is 0.22 to 0.50 ms at the
  spawn plus 1.8 to 3.2 ms to return, app-only. `Bun.spawn` does not wait for exec, measured
  separately at 20 spawns each: `/usr/bin/true` p50 0.85 ms, the compiled app binary in guard mode
  p50 0.27 ms, `bun -e` p50 0.26 ms, and awaiting the guard's exit p50 5.81 ms in the child's own
  time. Deferring the spawn past first frame would shrink the crash window and let an early page
  call see no guard, which `crust:crash-reporter` reports as `not-implemented`. Not changed.
- **Single-instance lock, `src/plugins/single-instance-lock.ts:90,162` via `src/runtime-single.ts:147`.**
  0.75 to 1.26 ms, CPU at ratio 0.85. Nothing to defer; the lock must exist before the platform.
- **Config load, `src/config/load.ts:40,47,88`.** 0.16 to 0.38 ms and one redundant `stat` of the
  file `findConfig` just stat'ed, worth about 0.1 ms, below this instrument's noise.
- **Logging, `src/logging/logger.ts:108`.** `configureLogger` writes nothing. The first record
  queues `mkdir`, `stat` and `appendFile` asynchronously in `src/logging/sink.ts:82-88`, so it is
  off the critical path already.
- **Shim load and selector preflight, `src/platform/darwin/appkit.ts:12-19` and `shim-instance.ts:159`.**
  4.9 to 8.0 ms, and the largest app-only block before `NSApplicationLoad`. It does not leave the
  total: a temporary `CRUST_SKIP_PREFLIGHT=1` build measured total 344.2 ms baseline against
  358.7 ms skipped, with the same 53.4 against 56.5 ms inside `NSApplicationLoad`. The class
  realisations move to the first send that needs them, exactly as the selector order probe found.
  Not changed, since the preflight's only product value is failing before a window exists.
- **Pump first tick, `src/platform/darwin/pump.ts:174-179`.** 13.5 to 18.1 ms of which 6.7 to 10.9
  is the run-loop slice waiting. The defer dial (`CRUST_DEFER_FIRST_PUMP_TICK`) already measured
  16.8 ms worse locally and 41.0 ms worse on a runner, and `src/app-mount.test.ts:117,127` pins
  the pump ahead of the windows and the mounts. Not changed.
- **Deep-link install, `src/app-loop.ts:146-171`.** 1.9 to 7.1 ms, installed before the pump so a
  launch URL cannot be lost on the first run-loop turn. Moving it after the window would put the
  first pump tick ahead of the delegate, which is the ordering the comment at `app-loop.ts:182-189`
  exists to prevent. Not changed.
- **Bridge port walk, `src/runtime.ts:96-118`.** No wait observed in any trace. `Bun.serve` binds
  the first attempt; the measured bind is 0.11 ms at `src/bridge/server.ts:105`.
- **Await chains, `src/app.ts:150-158`.** `platform.start`, `beginLaunch`, `openWindows` and
  `runMounts` are sequential, but each depends on the previous one's result, and the one
  independent promise in the window (the entry resolving while `beginLaunch` runs) measured 0 ms.
- **Window frame store.** `src/app-frames.ts:14-17` returns undefined with no dev memory, so a
  built app reads no state file, which the trace confirmed: no file work before the window.

## The measurement shape inflates the app arm

The app arm's mount runs before AppKit only because the fixture entry awaits `snapshot()` before
`app.run()` (`scripts/perf/fixtures/startup-app/main.ts:44-50`). That await resolves `entry()`
while `app.started` is still false, so `src/runtime.ts:199` runs the fallback mount. The mount is
then on the critical path: `mount:start` to `mount:built` is 22 to 23 ms, and the navigation is
issued at 184.5 ms.

The shipped shape is different. `templates/default/main.ts:19` awaits `app.run()` with no earlier
await, and the generated wrapper passes `entryModule` as a dynamic import
(`src/cli/build/wrapper.ts:76`), so `startApp`'s fallback sees `app.started` true and skips the
mount. Traced with the same binary and no `CRUST_STARTUP_OUT`, the navigation is issued at
158.1 ms and `mount:start` lands at 178.8 ms, after `run:openWindows`, overlapping WebKit's 133 ms
document wait. The mount costs nothing there.

So roughly 22 ms of the app arm's measured overhead is a harness artifact that a shipped app of
the scaffold shape does not pay, and the rest is the app-only list above.

## Verdict

The wall is not crust waiting in its own code. It is AppKit and WebKit bring-up shared with the
floor (about 87 ms of waiting across `NSApplicationLoad`, the pump slice, the webview create and
the finish launch), plus 12 to 13 ms of app-only work of which 8 ms is pinned by the pump and
deep-link ordering and the rest is filesystem and lock calls under 1.5 ms each. No change here
moves the wall beyond the instrument's 33 ms paired spread, so none was made.

What would change this: a quiet host where the 10 ms gate is measurable at all, or a change that
removes platform bring-up rather than relocating it. Both are outside crust's own launch path.

## Gate

The branch carries this document only; the tree is byte-identical to `perf/boot-modules` at
`4aa4c12a`.

```
bun check                  ✓ No type errors in 1,828 files [101.94ms]
bun run check:lines        PASS  no file exceeds 200 lines under src, scripts, examples, site, templates
bun test src/config src/logging src/bridge
                           444 pass, 0 fail, 1,321 expect() calls, 80 files [1.90s]
bun test src/runtime-*.test.ts src/app-run.test.ts src/app-mount.test.ts src/app-windows.test.ts \
  src/app-loop-platform.test.ts src/app-page-events.test.ts src/app-lifecycle.test.ts
                           152 pass, 0 fail, 477 expect() calls, 34 files [4.01s]
```
