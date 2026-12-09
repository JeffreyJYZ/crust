# The floor's span is matched to the app's

The app arm's span began with 1.0 ms of its own work while the bare arm's began with 19.0 ms of
conditions snapshot, so `appOverheadP50` compared unlike intervals. This moves the floor's snapshot
beside its launch, the same way the app's was moved, and prints each arm's span evidence so the
match is visible. Then it re-measures once.

## The change

New `scripts/perf/span-snapshot.ts`: spawn the conditions snapshot, mark `conditionsDone` right
away, attach a rejection handler, and hand the pending promise back to be awaited after the paint.
Three drivers use it, so the bare arm and every intermediate arm get the same placement:

- `scripts/perf/startup-bare.ts:59` (`bare` and the three intermediate arms)
- `scripts/perf/startup.ts:53` (`platform`)
- `scripts/perf/fixtures/startup-app/main.ts:87` (the app arm, previously inline)

`src/cli/perf/conditions.ts` stamps `at` before its subprocesses run, so a snapshot issued at a
span start and awaited at its end still names the moment it was taken. The launch path, paint
detection and load issue are untouched: every arm still opens a window, loads its page and reports
first paint.

`scripts/perf/startup-budget.ts` now carries each kept run's first mark and span start into
`ArmRun.span` and prints one evidence line per arm.

## Span-match evidence

Printed by this run, medians of five kept rounds:

```
startup-budget: span bare firstLine 9.1 ms -> conditionsDone 11.51 ms, pre-launch 2.41 ms, n 5
startup-budget: span webview-only firstLine 8.85 ms -> conditionsDone 10.85 ms, pre-launch 2 ms, n 5
startup-budget: span bridge-static firstLine 8.34 ms -> conditionsDone 11.25 ms, pre-launch 2.9 ms, n 5
startup-budget: span bridge-primed firstLine 8.55 ms -> conditionsDone 11.29 ms, pre-launch 2.74 ms, n 5
startup-budget: span app entryFirstLine 5.79 ms -> conditionsDone 6.79 ms, pre-launch 1 ms, n 5
startup-budget: span platform firstLine 12.61 ms -> conditionsDone 14.61 ms, pre-launch 2 ms, n 5
```

Every span begins after its own first line with the snapshot already spawned, and the work between
the first line and the span start is 1.0 to 2.9 ms on every arm. The span starts themselves differ
by 4.7 ms (app 6.8, bare 11.5): a compiled app reaches its entry line at 5.8 ms while the Bun
driver reaches its first line at 8.8 ms, and the app's pre-launch work is 1.4 ms smaller. That is
boot of the harness around the floor, not a harness row placed inside one span, which is what the
correction was for.

## The measurement, five rounds, ceiling 10

`STARTUP_BUDGET_MAX_LOAD=10 bun scripts/perf/startup-budget.ts --runs 5 --keep <tmp>`, prime round
discarded, reported load 5.81 (worst of start and end, under the ceiling).

```
bareP50 301.10   appP50 313.99
appOverheadP50 9.86        p95 41.30
appAfterSnapshotOverheadP50 14.00   p95 47.00
segments: floor-to-webview 1.28  webview-to-bridge -0.42  bridge-to-primed 6.87  primed-to-app -3.27
```

Per round, total pair then launch-only pair:

| round | app | bare | total pair | launch-only pair |
|---|---:|---:|---:|---:|
| 1 | 314.8 | 317.6 | -2.8 | 3.0 |
| 2 | 342.4 | 301.1 | 41.3 | 47.0 |
| 3 | 299.0 | 290.0 | 9.0 | 13.0 |
| 4 | 302.8 | 292.9 | 9.9 | 14.0 |
| 5 | 314.0 | 302.5 | 11.5 | 16.0 |

Four of five rounds sit at 3.0 to 16.0 on the launch-only pair; round 2 is the outlier at 47.0 and
sets both p95 figures. The same outlier pattern appeared in every run today.

## The verdict on 10 ms

The matched launch-only figure is **14.0 ms**, above the objective by **4.0 ms**. That is the
number to record: both spans now start at the same kind of point, so this is crust's launch work
against the floor's.

`appOverheadP50` reads 9.86, at or below 10, and that reading would be wrong as the answer. It
compares totals from process start, so it credits crust for reaching its entry in 5.8 ms against
the harness driver's 8.8 ms first line. The 3.0 to 4.7 ms difference is the Bun driver around the
floor, not a crust win, and adding it back lands on the launch-only figure. It also rests on a 41
to 47 ms p95 and a single 41 ms round at load 5.81, so even as a total it is not a reading to quote.

What was left out: `scripts/perf/startup-app.ts` (the standalone dev app driver) still awaits its
snapshot before `startApp`. It is not a budget arm and its samples are not in any segment chain.

## Gate

```
bun check                  ✓ No type errors in 1,831 files [171.25ms]
bun run check:lines        PASS  no file exceeds 200 lines under src, scripts, examples, site, templates
bun test scripts/perf/*.test.ts
                           125 pass, 0 fail, 351 expect() calls, 17 files [35.00ms]
```
