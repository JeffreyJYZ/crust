# The fixture now launches like a scaffold app

The app arm had been measuring a launch shape no shipped app uses. The fixture awaited its
conditions snapshot before `app.run()`, so its entry promise resolved with `app.started` still
false and `startApp` ran its fallback mount ahead of AppKit. The scaffold shape reaches
`await app.run()` with nothing awaited before it, so that mount lands after the navigation and
overlaps WebKit. This changes the fixture, re-measures the objective on the corrected shape, and
records what the old readings meant.

## The change

One file: `scripts/perf/fixtures/startup-app/main.ts`. The snapshot is still taken at the entry,
still marks `conditionsDone`, and its subprocesses still run beside the launch; it is no longer
awaited before `run()`.

```
86:	const conditions = shippedOut === undefined ? undefined : snapshot();
88:	conditions?.catch(() => undefined);
89:	if (shippedOut !== undefined) mark("conditionsDone");
90:	mark("runCalled");
92:	await app.run();
93:	mark("runReturned");
94:	await conditions;
```

The dev arm (`scripts/perf/startup-app.ts`) is unchanged: it takes its own snapshot before
`startApp` and its origin still excludes it.

## Proof of the shape, before and after in the same session

Five launches each, same temporary trace (wall and rusage at each launch boundary), same machine,
load 2.8 to 4.0, medians in milliseconds from process start. Both tables were produced today; the
trace was removed before this branch's gate.

| mark | before | after |
|---|---:|---:|
| `conditionsDone` (the harness row) | 29.2 | 7.0 |
| entry promise resolved (`rt:entryDone`) | 8.0 | 69.2 |
| `run()` entered | 29.7 | 6.8 |
| mount starts (`mount:start`) | 10.0 | 181.7 |
| crash guard armed (`darwin:crashSpawned`) | 29.1 | 195.7 |
| navigation issued (`win:loadIssued`) | 177.8 | 159.1 |
| `openWindows` returned | 197.8 | 181.5 |
| mount built (`mount:built`) | 206.8 | 195.9 |
| `ready` | 207.2 | 196.1 |
| document served (page `docServedAt`) | 326.2 | 308.3 |
| page script running (page `navAt`) | 345.2 | 328.3 |
| first frame (page `firstRafAt`) | 346.2 | 328.3 |

The shape change is visible rather than asserted:

- Before, the entry promise resolved at 8.0 with `app.started` false, the fallback mount started at
  10.0, and `run()` did not begin until 29.7. The mount's first stage ran for 19.1 ms ahead of
  AppKit, concurrently with the 22.9 ms snapshot.
- After, the entry promise resolves at 69.2, inside AppKit, because `run()` entered at 6.8 before
  anything was awaited. The fallback is skipped: `run:openWindows` returns at 181.5, `mount:start`
  is 181.7, and the mount finishes at 195.9, inside the page's wait to 308.3.
- The navigation is issued 18.7 ms earlier and the first frame 17.9 ms earlier.

## The objective on the corrected fixture

`STARTUP_BUDGET_MAX_LOAD=10 bun scripts/perf/startup-budget.ts --runs 5 --keep <tmp>`, five kept
rounds, prime round discarded, load 3.98.

| field | value |
|---|---:|
| `bareP50` | 312.53 |
| `appP50` | 313.45 |
| `appOverheadP50` | -4.61 |
| `appOverheadP95` | 35.46 |
| `appAfterSnapshotOverheadP50` | 15.00 |
| `appAfterSnapshotOverheadP95` | 55.00 |
| `runs` | 5 |
| `load` | 3.98 |

Per-round app minus bare on the total: +35.5, +4.3, -4.6, -9.7, -15.6. Median -4.61.

The segments, which this change makes unreliable:

```
floor-to-webview -1.61   webview-to-bridge 7.10   bridge-to-primed 12.80   primed-to-app -20.29
```

`primed-to-app` at -20.29 is not a crust win. The intermediate arms are the bare driver under
other flags, and that driver still awaits its snapshot before its launch, so its spans carry the
harness rows the app arm no longer carries. The chain compared unlike spans and must not be read
as attribution until the drivers are corrected too.

## The floor comparison warning

The bare arm is untouched and still measures what it always did, but the two spans are no longer
the same kind. The kept samples from this run give the app 1.0 ms from its entry line to
`conditionsDone` and the bare arm 19.0 ms from its first line to `conditionsDone`. The bare total
therefore carries 19 ms of pre-launch harness that the app total does not, and the total pair
understates the launch difference by that amount.

Two readings correct for it and agree:

- launch-only, `appAfterSnapshotOverheadP50`: **15.0 ms**
- total plus the bare harness, -4.61 + 19.0: **14.4 ms**

So the honest launch difference is about 14 to 15 ms, not the -4.6 the raw `appOverheadP50`
prints, and not under the 10 ms objective. The gap is about 4 to 5 ms.

Making the floor symmetric means moving the bare driver's snapshot off its measured span the same
way, which changes what the floor measures. That is the owner's call and was not done.

## What the old readings meant

The old `appOverheadP50` of 28.14 (load 4.12) and the old launch-only 29.0 were taken on the old
shape. Same-session traces put the app's pre-launch block at 18 to 23 ms: a 22.9 ms snapshot,
with the 19.1 ms mount prefix running concurrently beneath it. The mount prefix has no floor
counterpart and is what the launch-only metric lost: 29.0 at old shape, 15.0 now, a 14 ms drop.
The total metric fell 32.7 ms because it also stopped charging the app its snapshot while the
floor still pays its own.

Applying that to `docs/reviews/perf/29-startup-verdict.md`:

- Every `appOverheadP50` in its table (20.42, 18.19, 16.23, 10.70, 19.84, 10.79, 6.16, 14.95,
  20.11, 11.86, 10.98) was a total from the old shape. Each is inflated by the app's pre-launch
  block, 14 to 20 ms of it not matched by the floor, so each overstated the launch difference by
  roughly that much. The doc's own after-snapshot pair, 29.0, is the figure that should have been
  compared to 10.
- "The objective is not met" survives, but the gap was about 19 ms by the honest metric, not the
  8 to 18 ms the totals implied, and on the corrected fixture it is about 5 ms.
- "The spread is larger than the distance" survives in kind. The corrected run still drifts 50 ms
  across five rounds and has a p95 of 35 to 55. What changes is that the bias was 14 to 20 ms,
  larger than the 8 to 18 ms spread, so part of the apparent distance was shape, not noise.
- "The platform is not crust's to remove" survives. The stage trace still puts `NSApplicationLoad`
  at 49 to 54 ms of wall against 23 ms of CPU, and the floor calls the same at
  `scripts/perf/startup-bare.c:53`.
- "Only the plugin change touched the launch's own CPU" survives as a delta: a two-tree A/B has
  the same shape on both sides, so the 16.6 ms CPU and 9.4 ms wall differences stand. Their levels
  do not.
- "The remaining crust work either moves or is needed before a page can call it" needs revising
  for the mount. Deferred plugins are still needed before a page can call one, but their build is
  overlapped in a normal app, and only the fixture's early await put it on the critical path.
- "What would change the answer: a quiet host and one change worth more than 8 ms of CPU" needs
  revising. Correcting the harness was worth 14 ms of launch on its own, with no product change.
- The 0.9 ms budget disagreement between main and the branch (11.86 against 10.98) is not explained
  by this shape: both trees carried it. Those two totals were inflated, the disagreement stands.
- The "best wall reading 10.98 at load 3.11, 1 ms from the target" was an inflated total measured
  against a 10 ms target while the same tree's launch-only figure was near 29.

## Gate

```
bun check                  ✓ No type errors in 1,828 files [129.19ms]
bun run check:lines        PASS  no file exceeds 200 lines under src, scripts, examples, site, templates
bun test scripts/perf/*.test.ts
                           118 pass, 0 fail, 338 expect() calls, 15 files [29.00ms]
```
