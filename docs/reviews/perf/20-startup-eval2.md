# 20: compiled module evaluation, and what the shimLoaded span brackets

Headline correction: the `shimLoaded` to `appLoadEntered` span (about 4.6 ms in the phase table
on main, 3.2 to 3.7 ms here) is not module evaluation and not library mapping. It is a fixture
artifact. On the compiled fixture binary it brackets a first unit dlopen (always the crash unit,
loaded when `startCrashPart` arms handlers during mount), the fallback mount running before
`app.run()` because the fixture's snapshot await yields, a second dlopen that only binds symbols,
and the selector preflight. A normal shipped app mounts after first navigation, so its span is
only symbol binding plus preflight, about 2.4 ms. The fixture's 3.2 to 4.6 ms figure includes
work a shipped app never pays inside that span. The shim-split record
(`19-startup-shim-split.md`, on `docs/startup-dlsym-record`) read the span as TypeScript
evaluation between the shim load and the app entry. That reading was a correct measurement of
the wrong quantity, the same mistake as the last three corrections to this objective, each in
different clothes.

## Method

`scripts/perf/startup-eval2.ts` builds a normal `crust build` first (which writes the generated
wrapper and assets), then compiles that same wrapper with `Bun.build`, the same `--compile`,
`--trim` and bytecode flags `compileApp` uses, plus one stamp plugin. Every crust source module
gets an enter stamp at the top of its body and an exit stamp at the end. Imports hoist above the
enter stamp in a bundle, so a parent interval holds only its own body and children are separate
intervals; self time is the interval minus any nested interval. Stage stamps in the probe build
only split the native span: first `shim()` call, first unit load, platform start, preflight
start and end. Every launch ran under `probe-run` with Finder frontmost (never a terminal, never
an activation by this lane), frontmost read before and after each launch.

Seven instrumented runs before the change, seven after. One-minute load sat between 1.5 and 2.7
across both sets, so single-run figures move; medians below are over the warm runs.

## Module count, compiled against recorded

| reading | modules |
| --- | --- |
| Static count from `src/index.ts` (the 77 in the brief, 76 counted now) | 76 |
| Static count from the fixture entry (`startup-module-count.ts`) | 93 |
| Stamped on the #218 compiled entry, before its first line | 87 to 100 |
| This probe, wrapper entry, before the fixture entry first line (before) | 224 |
| This probe, same, after the barrel deferral below | 185 |
| This probe, total stamped by first frame (before and after) | 452, then 453 |

The 224 is the shipped wrapper graph, not the fixture entry graph: crash guard, config, assets,
the runtime static graph, the darwin platform graph, then the entry import. The 452 total adds
the mount graph (runtime plugins and their adapters). Almost all of it stamps before
`appLoadEntered` in the fixture, for a harness reason named below, not because a normal app
evaluates it there.

Recorded dev numbers for scale: the runtime import measured 20.47 ms median before #206 and
10.53 ms after, in source, contaminated. The shipped fixture entry measured 19.4 ms before the
#218 entry fixes and 18.0 ms after, then bytecode took the entry first line from 18.6 ms plain
compile to 4.6 ms (#218). This probe's entry first line, warm, is 5.3 to 6.4 ms in both sets:
the bytecode number and the source number are different currencies, and the wrapper graph is
larger than the entry graph #218 stamped.

## Per-module self times

Before the entry first line, no module body dominates. After the change, the largest self times
(median of 7) are all under 0.035 ms:

| self median | module |
| ---: | --- |
| 0.032 ms | fixture dist/crust-entry.ts (generated wrapper) |
| 0.027 ms | src/app.ts |
| 0.026 ms | src/plugins/child-env.ts |
| 0.023 ms | src/plugins/single-instance.ts |
| 0.021 ms | src/platform/darwin/preflight.ts |
| 0.019 ms | src/logging/redact.ts |
| 0.018 ms | src/platform/darwin/shim-instance.ts |

Sum of self times before the entry first line: 0.37 ms median before, 0.32 ms after. The wall
from the first stamp to the entry first line is about 4.1 ms warm in both sets. The rest is gap:
per-module bundle init overhead between one module exit stamp and the next enter stamp, spread
over 224 (then 185) modules at roughly 17 microseconds each. Module evaluation cost in bytecode
is mostly that per-module overhead, not body work, so the lever is module count before the entry,
not any single body.

Over the whole run the two large self times are harness and pause artifacts, stated plainly:
the fixture entry itself at 0.94 ms median (its synchronous snapshot prologue runs inside its
module interval), and `src/plugins/shell-group.ts` at 0.73 ms, a 91-line module whose interval
contains no other stamp. That gap is first-execution or GC cost landing on whichever module is
running; its body is a WeakSet, a Set and function definitions, and no reading here treats it
as shell-group work.

Side effects at import, named: `mountable.ts` builds `RESERVED_PLUGIN_NAMES` at import from
spelled-out names (the #218 fix, kept); `preflight.ts` builds the selector tables; `app.ts`
constructs the `app` singleton; the bridge client modules build the injected bootstrap strings
the first document needs. None of these is registry population for mounted plugins: plugin
modules evaluate at mount, after the first navigation in a normal app.

## The shimLoaded to appLoadEntered span, split

Medians of the warm instrumented runs, milliseconds. The residual is consistently about
-0.36 ms: the unit-load stage stamps before the library search and mapping, and the constructor
stamp lands about 0.36 ms after that stage, so the accounted parts overshoot the native span
by that offset in every run.

| piece | before | after |
| --- | ---: | --- |
| Native span, shimLoaded to appLoadEntered | 3.22 | 3.65 |
| First unit load stage to platform start | 1.12 | 1.63 |
| Platform start shim() call (second dlopen, symbol binding) | 0.30 | 0.29 |
| Shim return to preflight start | 0.005 | 0.005 |
| Preflight loop | 2.17 | 2.12 |
| Residual (stage-to-constructor offset) | -0.36 | -0.37 |

The first unit load is always the crash unit (`unit:crash`), loaded when `startCrashPart` arms
handlers during the mount. In the fixture that mount runs during the entry snapshot await: the
floating `main()` suspends on the snapshot, the entry import resolves, and `startApp` fallback
mounts the native plugins before `app.run()` is ever called. A normal app entry calls `run()`
with no snapshot in between, so its mount runs after the first navigation, its first dlopen
of the shared library is the platform-start `shim()` call, and its span is symbol binding plus
preflight only, about 2.4 ms (0.3 ms binding plus 2.1 ms preflight). The span the phase table
measured on the fixture (4.6 ms, 3.2 to 3.7 here) brackets mount tail and snapshot remainder that
a shipped app does not pay inside it.

Shipped versus fixture, stated plainly because it changes what the objective number means: the
fixture entry's own snapshot prologue sits inside its module interval (0.94 ms median self time),
and its snapshot await yields the thread long enough for the fallback mount and the crash-unit
dlopen to happen before platform start. The budget's after-snapshot origin removes the snapshot
wall time itself, but the span and the module counts above still attribute that fixture-only
ordering to crust. A shipped app has no snapshot await before `run()`, no early fallback mount,
and no crash-unit dlopen before platform start, so the same marks measure a different quantity.

## Preflight, per entry

A fresh-process probe (no window, dlopen inside the first entry) priced the groups after the
split: startup 67 entries took 7.68 ms with the first entry (`NSApplication sharedApplication`)
at 6.87 ms, which is the dlopen and first FFI calls; the panel group (18 entries) took 0.041 ms,
cursor (8) 0.014 ms, window state (9) 0.008 ms and chrome (3) 0.006 ms. A second startup pass
took 0.021 ms. The deferred groups cost about 0.07 ms warm in total. In the shipped app the
preflight loop reads 2.1 ms in both sets because its first calls (class lookup, selector
registration, the first `shim_responds` and `shim_instance_method` FFI calls, and the WKWebView
class lookup at 0.216 ms fresh) are fixed costs the entry count does not move. The split below
is kept because it removes those class lookups from a launch that never opens a panel or moves
a cursor, and because each group keeps the launch refusal wording at first use; its measured
value on this machine is small and the span medians above do not improve inside the noise.

## What moved on the branch (not merged), and what stayed eager

Moved to first use, each keeping its named refusal (`-[Owner selector] not implemented`, thrown
as `<feature> preflight failed` by `requirePreflight` in `preflight.ts`, pinned in
`preflight.test.ts`):

- The darwin barrel at platform creation. `app-loop.ts` now imports
  `platform/darwin/platform-factory.ts` on both darwin paths instead of `@/platform/darwin`.
  The barrel-only adapters (dialog and panel, menu, window adapter and their plugin modules,
  39 stamped modules) now evaluate at mount, when `runtime-plugins-darwin.ts` imports the
  barrel after the first navigation. Pinned in `app-loop-darwin-import.test.ts`: the factory
  graph carries none of them, and `loadDarwinPlatform` still builds a `DarwinPlatform`.
- Panel selectors (`PANEL_PREFLIGHT`, 18 entries), checked by `darwinPanelShim` at its first
  open or save, before the C sections send them.
- Cursor selectors (`CURSOR_PREFLIGHT`, 8), checked by the window chrome sends at first use.
- Window state selectors (`WINDOW_STATE_PREFLIGHT`, 9), checked by `windowStateSends` at each
  first send. Window chrome selectors (`WINDOW_CHROME_PREFLIGHT`, 3), checked likewise.
  `styleMask` stayed at launch because the launch report reads it in `platform.start()`.

Stayed eager, exactly what the launch or the first frame needs: config load and validation with
its named `ConfigError` (untouched), the bridge bind before the window (untouched), the `app`
namespace and entry plugins a page can call from its first script (untouched, with the late
handler table), and every selector sent before the first frame (window and webview creation,
the load request, activation, the menu install and its C sends, the launch report reads).

## Why this is not merged

The code stays on `perf/startup-eval2`; this record is published on its own. Three primed
harness runs read app overhead p50 at 21.93, 23.79 and 18.67 ms at load 2.41, 3.16 and 2.87,
all contaminated, so the spread neither credits nor convicts the change. The measured gain is
a 17 percent module-count reduction before the entry (224 to 185 modules) worth about 0.05 ms
of self time (0.367 to 0.318 ms), with the deferred preflight groups at about 0.07 ms warm.
That does not justify new first-send machinery in the shipped path. The correction above, that
the headline span is a fixture artifact, is the durable result.

## Harness readings

Three primed runs of `bun scripts/perf/startup-budget.ts --runs 11 --keep
docs/reviews/perf/startup` under `probe-run`, Finder frontmost before and after each run.
The load column is the run summary load (the higher of its start and end readings). Refused
attempts between runs read 2.29, 3.06, 2.41, 2.11 and 2.10 at the start gate and took no
samples; ambient load plateaued above the 2.0 ceiling (system daemons spinning alongside the
agent), so run 3 used the budget's documented shared-machine ceiling,
`STARTUP_BUDGET_MAX_LOAD=2.5`, and is the same contaminated quality class as runs 1 and 2,
whose end readings already exceeded 2.0. No run here is a clean reading, and none is claimed
as one: the three p50s span 18.67 to 23.79 ms, inside the spread the objective ledger records
for this machine, so they neither credit nor convict the changes above.

| run | appOverheadP50 | appOverheadP95 | load |
| --- | ---: | ---: | ---: |
| 1 | 21.93 ms | 45.44 ms | 2.41 |
| 2 | 23.79 ms | 32.24 ms | 3.16 |
| 3 | 18.67 ms | 35.89 ms | 2.87 |

## Gates on `perf/startup-eval2`

- `bun check`: no type errors, 1,810 files.
- `bun run check:lines`: PASS.
- Runtime, config, bridge and registry tests: 160 pass across the runtime, config and registry
  files; 297 pass across bridge and the window and panel adapter files; darwin shim and arity
  14 pass; the new preflight and darwin-import tests pass with the earlier targeted batch
  (23 pass across 6 files). Every test launch ran under `probe-run`, Finder frontmost before
  and after.
