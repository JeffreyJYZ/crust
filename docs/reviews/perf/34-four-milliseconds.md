# Four milliseconds: none of the three is safely removable

The matched-span figure is 14.0 ms against a 10 ms objective. The candidates were re-examined for
where their wall goes, not for whether they can be deferred. Two are required work and one had a
redundant syscall. The removable sum is under a tenth of a millisecond, so the 14.0 ms stands.

All stage numbers below are medians of five launches of the shipped fixture, same trace, and the
fixture was built with the fresh `dist/native` shim exactly as `buildAppArm` does.

## Crash guard, `src/runtime-crash-guard.ts:106-163`

The gap after the spawn is not a pipe, a file read or an await. Split from inside the guard:

| step | wall |
|---|---:|
| `mkdirSync` the data root | 0.20 |
| `rmSync` the old record | 0.19 |
| `armGuardToken`, a 0600 write | 0.26 |
| `processStartTime`: dlopen and `proc_pidinfo` | 0.33 |
| `guardLaunch`: the environment copy | 0.16 |
| `Bun.spawn` | 1.66 |
| `trackChild`, an `.exited` registration | 0.08 |
| the parent's `exit` hook | 0.06 |
| whole guard call | 2.90 |
| `armCrashHandlers`: unit bind 0.16, sigaction and record truncate 0.11 | 0.50 |

`trackChild` is not the two milliseconds. The tail is the spawn itself plus five synchronous
filesystem and identity calls, all of which must finish before the guard can record a fault: the
token is how the guard tells a clean exit from a crash, the record clear is how this run cannot be
read as the last one, the start time is the pid-reuse identity, and un-armed handlers would record
nothing. Nothing can return earlier without losing the startup crash window.

What mattered more: in the matched shape this whole path runs from `run:openWindows` onward, inside
the page's wait. The trace puts the mount start at 181.7 ms and first paint near 328, so the guard
costs 0 on the first-frame path. It factored into the old 28 ms only while the fixture mounted
before AppKit.

## Deep link, `src/app-loop.ts:146-190`

| step | wall |
|---|---:|
| `deepLinkUnit()`: locate and `dlopen` the unit's symbols | 0.49 |
| `crust_deeplink_install`: ObjC delegate sends | 0.10 |
| adapter, argv scan, buffer read, timer | 0.20 |
| whole install | 0.79 |

There is no wait here: 0.79 ms of this process's own work. The earlier 1.9 to 7.1 ms figure came
from a manual trace build that embedded a cached release shim, one without the deep-link,
lifecycle, network and media-capture symbols; those units then compiled with TinyCC at launch, up
to 35 ms, and the guard numbers in that same session inherited the same stale library. The
budget's app arm always embeds the fresh shim (`buildAppArm` copies it), so its deep link was the
0.8 ms path all along.

The ordering rule stands: the delegate is installed before the pump, so the first run-loop turn
cannot drop an opening URL. Nothing here moves.

## Config, `src/config/load.ts:38-56`

The redundant `stat` was real. `findConfig` only answers a path it has just stat'ed, and
`loadConfig` then stat'ed it again before reading it. It now checks existence only for an explicit
`configPath`, where no search ran. The searched path does one stat to find the file, one for the
module's mtime, and reads it. Explicit paths keep their "crust config not found" error unchanged.

Worth about 0.1 ms. Removed because it was pure waste.

## Everything else in the app-only column

- Single instance, `src/runtime-single.ts:147`: 0.75 to 1.26 ms, the adapter's module plus `O_EXCL`.
  It must exist before the platform builds, or a second launch builds AppKit.
- Bridge start, `src/runtime.ts:96-136`: 1.2 to 3 ms. The page cannot be served without it.
- Two user scripts on the configuration, `src/platform/darwin/window-create.ts:170`: 2.9 to 3.2 ms,
  required before the document loads or a page has no `window.crustInvoke`.
- Selector preflight, `src/platform/darwin/appkit.ts:12-19`: 4.5 to 8 ms, already measured to
  relocate rather than disappear.
- Pump first tick, `src/platform/darwin/pump.ts:174-179`: 13 to 39 ms of run-loop slice, ordering
  pinned by `src/app-mount.test.ts:117,127`, the defer dial measured 16.8 ms worse.
- `isDirectory` and `readIndex`, `src/runtime-host.ts:155-189`: 0.2 to 0.4 ms; a built app's index
  comes from its asset table, and the directory stat is one syscall on a path the wrapper passes.

Sum safely removable: the one stat, under 0.2 ms. Under a millisecond.

## The measurement could not be retaken

Two attempts at the five-round matched-span run were refused or rendered invalid by another
session on this Mac: the first at load 18.45, then the machine sat between load 13 and 80 for more
than fifteen minutes while a `battle-draw` Rust build held every core (one `rustc` at 753 percent).
The ceiling is 10, so no run was taken there. A reading from that window would have been worse than
no reading.

The last valid matched-span run stands unchanged: five rounds at reported load 5.81,
`appOverheadP50` 9.86 with p95 41.30, launch-only `appAfterSnapshotOverheadP50` **14.0** with p95
47.0, per-round launch-only 3.0, 47.0, 13.0, 14.0, 16.0, per-round total -2.8, 41.3, 9.0, 9.9,
11.5. A 0.1 ms change cannot move a figure whose spread is 44 ms, so the answer remains 14.0 ms,
four milliseconds above the objective.

## Gate

```
bun check                  ✓ No type errors in 1,831 files [159.05ms]
bun run check:lines        PASS  no file exceeds 200 lines under src, scripts, examples, site, templates
bun test src/config src/runtime-crash-*.test.ts src/app-loop-*.test.ts
                           168 pass, 0 fail, 491 expect() calls, 29 files [574.00ms]
bun test src/runtime-*.test.ts
                           116 pass, 0 fail, 411 expect() calls, 28 files [1.72s]
```
