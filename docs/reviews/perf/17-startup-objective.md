# Startup objective, the whole record

This gathers the startup objective as it stands into one place, so a reader does not have to
reconstruct it from ten reviews. Every figure is quoted from the document, sample, commit or
pull request named beside it. Nothing was recomputed for this file, and nothing here claims the
objective is met.

## 1. The objective and what it is measured against

The objective is crust's own startup overhead under 10 ms (`BUDGET_MS` in
`scripts/perf/startup-budget-summary.ts`), not 10 ms of process startup. A bare AppKit window
and a stock WKWebView already cost 536 to 568 ms to first frame on this machine
(`10-startup-bare.md`), and `scripts/perf/startup-budget.ts:4-7` says the same: what crust owns
is its overhead over that floor.

The floor finishes its launch. `bare-launch`, the default since `16-startup-floor-launch.md`,
calls `-finishLaunching` and installs a minimal main menu before it orders its window front,
which is the state every real app is in when its first window appears. The app arm is the
fixture built by the repo's own `crust build`, and its binary is started
directly, never through the dev-mode TypeScript entry (`15-startup-shipped.md` and the budget
header). The arms run as child processes, paired and interleaved, with the order alternating
every round, so drift lands on both arms and cancels in the per-pair difference. A run is
refused with exit 2 when the one-minute load average is over 2.0 before the first arm; the end
reading is recorded in the JSON but never refuses a run, because the run's own launches raise
it.

The first baseline of this shape was bare 315.6 ms p50 against crust 367.5, a 51.8 ms paired
difference (`11-startup-baseline.md`, load 9.34 to 9.80). The floor prototype later paired at
2.2 ms over bare across 15 rounds, under the objective, which moved the work from the floor to
the crust rows (`12-startup-floor.md`, branch `perf/startup-floor`).

## 2. Four instrument corrections

Four readings shrank once the instrument was fixed rather than the app: each earlier reading had
something that was not crust, or not the app's steady state, inside the difference.

| Correction | Size | Why the earlier reading was wrong | Carried by |
|---|---:|---|---|
| Probe-only Space placement | 118.3 ms of a 209.5 ms app overhead | The fixture asked for `space: "own"` and the harness hold, work a default app never pays | `13-startup-navfirst.md`, main |
| TinyCC compile of the shim | 21.5 ms on the app arm | A checkout has no `dist/native`, so the shim compiles at launch; a built app dlopens it | `15-startup-attribution.md`, branch `perf/startup-attr2` |
| Floor that skipped `finishLaunching` | about 18 ms | The floor ordered its window after `NSApplicationLoad` alone, with no finish and no menu | `16-startup-floor-launch.md`, main |
| WebKit warming per client kind | 67 of 104 ms in the worst pair | A warm floor was paired against a cold app, or the reverse | PR #215 body, branch `perf/startup-tail`; no doc on main |

**Space placement.** `13-startup-navfirst.md` measured 118.3 ms of the 209.5 ms app overhead
over twelve pairs as probe-only Space placement. The same hold without it was 109.1 ms, and a
visible, never-activated window with no hold was 91.3 ms, the frontmost app unchanged in 12 of
12. The corrected fixture reports `appOverheadP50` 106.58 and `appOverheadP95` 135.13; 209.5 is
the Space-inclusive figure, not the app's cost.

**TinyCC compile.** On the corrected fixture the shim compile and load was 21.5 ms p50, the
largest crust-owned item on the arm, with the runtime module graph at 20.6 ms next
(`15-startup-attribution.md`, branch `perf/startup-attr2`). A checkout has no `dist/native`, so
TinyCC compiles the shim on every launch; a built app dlopens it instead. The older harness
reads 23 ms in `11-startup-baseline.md`.

**The floor.** `16-startup-floor-launch.md` paired a launch-finishing floor against the old
one: +17.89 ms p50 over 14 pairs and +17.85 over 12, the sign in 24 of 26. App overhead read
110.18 ms over the old floor against 84.00 over the launch floor: the old floor had no menu at
all, so about 18 ms of AppKit work was charged to crust.

**WebKit warming.** At 11 runs the p95 is the worst pair, 104.3 ms: the floor at its minimum
of 331.5 against the app at 435.8, where 67 ms of the 104 was the floor's own deviation
from its median (PR #215). WebKit reuses its warm process only for the same client kind, so a
launch after a different kind pays about 80 ms once: bare 333 ms after itself against 417 after
the app, the app 366 after itself against 420 after bare (commit `2f84fd83`, branch
`perf/startup-tail`).

## 3. The dev arm against the shipped arm

`15-startup-shipped.md` (main) paired the dev arm against the same fixture built by the repo's
build path and started directly: dev 442.3 ms, shipped 358.6 ms p50, delta -86.4 over 12 pairs,
shipped faster in 11 of 12. A second 12-pair run gave -79.6, same 11 of 12. Every reading was
contaminated (load 2.53 to 3.29, 3.83 to 5.29 in the first run).

The shipped arm was not paying the harness conditions snapshot the dev arm paid, so part of
that delta was an instrument. Once both arms took the same snapshot at their first line:

| n=12, p50 | dev | shipped | paired delta |
|---|---:|---:|---:|
| first run, before the shared snapshot | 442.3 | 358.6 | -86.4 |
| re-run, both arms snapshot | 403.5 | 369.6 | -39.2 |

The snapshot costs 20.0 ms on dev and 22.0 on shipped; the per-pair difference is 0 to 5 ms,
p50 2, so -39.2 to -60.0 is not a 21 ms harness win, the pairs reorder around the median. The
-86.4 also does not reproduce because the dev arm now dlopens a prebuilt shim at 4.1 ms where
the first run compiled it at 21.9.

## 4. What was removed and what it was worth

**The shim preflight.** Two things share that name. The 105-selector preflight in
`src/platform/darwin/appkit.ts` still runs: it measured 2.0 ms, tied with the menu install, and
the startup audit lists it as not worth cutting (`12-startup-platform-attr.md`, branch
`perf/startup-platform-attr`; `docs/plan/perf/startup-audit.md`, branch `perf/startup-audit`).
What left the launch was the TinyCC compile behind it: the budget's shim preflight
(`scripts/perf/startup-budget-shim.ts:21-26`) builds `dist/native` once before any sample, so
the ~21.5 ms compile is never charged to crust, and the prebuilt `dlopen` costs 0.56 to 0.62 ms
warm, 3.26 cold, against the 23 ms compile in `11-startup-baseline.md`.

**The import graph, 20.47 to 10.53 ms.** #206 (`314bab5f`, main) kept the runtime off the
plugin, config and bridge barrels, so each consumer imports the module it uses. The commit
message records `src/runtime.ts` import time as 20.47 ms median before and 10.53 after; the
unchanged plugin barrel measured 12.8 to 13.5 across both, so the drop is not load drift. Both
runs were contaminated, load 2.9 and 2.3.

**The pump starting with the launch.** `15-startup-pump.md` (main) starts the pump at launch
instead of after `ready`. Over 12 paired rounds first frame p50 fell from 515.1 to 494.1,
document served 478.5 to 456.5, `ready` rose 361.1 to 374.7. Mean first-frame delta -30.6, sd
25.3, t about -4.2, negative in 12 of 12; without the warm-up pair -24.2, still 11 of 11. The
verdict is about 21 to 22 ms at p50, projecting the 184.5 ms objective line to about 163.5. The
`ready` cost is the mount and the pump sharing one thread.

**Two flakes fixed on the way.** #204 (`3db6cbfe`, main) changed
`src/plugins/shell-stream.ts`: a quiet-window settle cancelled the drain's reader, so a consumer
stalled past 750 ms discarded rows the writer had produced. Only a ceiling cancels it now. With
a 900 ms stall the old wait settled at 2 of 10 rows while a raw pipe later saw all 10; the new
one lands all 10. The same PR fixed the dev reload test, where `fs.watch` arms asynchronously and
a token written right after the watcher could be lost: 9 of 300 runs missed it under load, and
an independent raw watcher missed the same writes, so the miss was in the notification. The
test retries through `publishReload` until a frame proves the watch is live, then writes one
final token and asserts exactly one frame.

## 5. What was measured and rejected

**Mounts after the first painted turn.** `16-startup-postpaint.md` (main) armed the deferred
mounts on the pump's first painting tick through two optional `Platform` members,
`afterFirstPaint` and `stopPump`. The first 10-pair run read a first-frame median of -17.2 and a
`ready` median of +24.5. After #202 merged, the deciding ABBA run of 12 rounds put combined
against #202 at +3.8 ms median (+2.7 mean) on the frame and +4.5 (+2.0) on `ready`, no arm
separated from another. The page's first frame is quantised to its vsync, about 16 ms, which
swamps 2 to 4 ms deltas. Rejected: two optional members, a later `ready`, no evidenced benefit.
#209 closed, the code stays on `perf/startup-postpaint`.

**Inline document loading.** `15-startup-inline.md` (branch `perf/startup-inline`) served the
first document from the bridge's own state instead of fetching it over loopback HTTP. Over ten
clean pairs the document was served 31.7 ms earlier on mean (median -31), but first frame was
18.2 ms later (median +21.5, 9 of 10 positive): the HTTP round trip was overlapping WebKit's
compositor warm-up, not adding to it. Not a startup win, kept on the branch for the record.

**The first pump tick.** `15-startup-pumptick.md` (main) measured 22.6 ms p50 wall and 14.4 CPU
over six clean runs. Of that, 20.3 ms wall (13.0 CPU) sits in the remainder after the painting
check, and the dyld image count rises 1160 to 1162 on tick 0 with `ScreenTime.framework` and
`FamilyControlsObjC.framework`, stays flat on tick 1, then rises 1162 to 1165 on tick 2 with
`SafariSafeBrowsing`, `LinkSecurity` and `AccessibilityBundles`. An in-process probe with no
window loaded 548 images on its first call, so this is AppKit's one-time event-service warm-up,
not crust code. Nothing in it is avoidable, and warming the stack earlier needs its own pair.

**Deferring `finishLaunching`.** `15-startup-finish.md` (main): whichever of finish and the menu
goes first pays 10 to 13 ms, the second 1.4 to 1.9; deferring both gives a white first frame and
no menu, so one must precede the raise and the menu must precede it for a complete bar. Paired
deltas were inside noise (p50 -14.59, MAD 13.26). Rejected, and pinned in
`src/platform/darwin/window-create.test.ts`.

## 6. Where it stands

The objective is not met, and it is closer than it has ever been. Two quiet readings exist, both
11 runs, both on the shipped arm against the launch floor:

| reading | p50 | p95 | floor p50 | app p50 | start load |
|---|---:|---:|---:|---:|---:|
| earlier | 13.08 | 132.65 | 404.00 | 410.30 | 1.96 |
| latest | 12.36 | 31.86 | 332.84 | 346.48 | 1.81 |

Neither is archived: `measureArm` deletes each sample after reading it, so every figure above is
quoted from a run this doc cannot recheck, a defect in the instrument rather than the reading.

The p95 fell by a factor of four without the app changing, which is `roundLaunches`: each arm
launches twice per round and only the second is kept, so a kept launch never follows a launch of
a different client kind. WebKit warms per client kind and charges about 80 ms to the first launch
after a switch, which is what made the earlier p95 the worst pair rather than the worst start.

Bytecode landed (`#218`, `#220`) and did not move the number: entry evaluation fell from 18.6 to
4.6 ms over eight interleaved pairs, and app overhead moved 13.08 to 12.36. Likely reason, stated
as a hypothesis rather than a finding: the first frame is gated by WebKit's web process, so entry
speed hides behind it, the same shape as the inline-document and paint-wait results.

Between the two quiet sessions the floor moved 404 to 333 and the platform arm's overhead moved
-4.95 to +34.51, swings larger than the metric, so neither figure is settled yet.

**The swing, named (2026-12-09, `--keep` samples plus a transition probe).** The earlier reading
predates the warm-up pairs: it is the reading quoted from PR #214, taken under the single-launch
alternating instrument, before #215 paired like with like and before #218 and #220. The client
kinds are bare and platform together (both bun-hosted drivers) against the compiled app binary:
alternating bare and platform single launches stay warm (bare 330.1-349.9, platform 346.5-363.5
after the first), while alternating either of them with the app is cold on every launch (bare
413.5-421.7, app 377.2-417.8, platform 382.6-431.6). Under the old rotation the platform followed
the bare in two of three slots and stayed warm, the bare followed the app and was cold in two of
three, and the app followed a bun-kind arm and was cold always. That is the whole swing: the
floor and app medians were cold-kind medians (404.00 and 410.30), the platform median was already
warm, so the platform arm moved only about 6 ms between instruments while its paired overhead
swung with the floor. The cold cost lands in the navigation-to-first-frame segment only (bare
firstRaf 220-225 ms cold against 139-157 warm, platform navigation 197-206 against 154-156, app
window-to-navigation 183-211 against 146-157); shim, snapshot, bridge and platform.start()
segments are identical cold and warm.

Under the warm-up-pair instrument the discarded launch absorbs that cost in every round: across
three 11-run sessions (198 launches, start loads 1.84, gate-passed after a 2.06 shell reading,
and 1.98) every kept launch is warm, round 0 kept launches are not elevated (bare 319.9-323.8,
platform 345.4-353.4, app 330.4-334.8, all at or below their medians), and app overhead p50 reads
8.91, 12.78 and 11.68 (spread 3.9 ms, inside the 10 ms metric) with platform overhead at 23.67,
21.21 and 34.20. Session-start costs land on round 0 warm-ups: the rebuilt app binary's first
exec records 24-26 ms to its entry line against 4.3-7.8 ms warm in every session, and the
long-idle first session added a further ~52 ms inside the first app launch's window-create
interval. One warm-up per kind switch is enough: in consecutive blocks the first launch after a
switch is cold and the second is already at block-warm values in all six blocks measured.

**Validation of the prime round (2026-12-09).** The budget now discards its first round
(`PRIME_ROUNDS = 1`), and rotation indexes kept rounds so the kept sequence is identical to the
pre-prime instrument: the prime round adds launches before measuring and changes nothing else.
Cost, measured: walls 29-30 s against 27-28 s for the same 11 kept runs without it, i.e. the
prime round's 6 launches at about 2 s. Readings (11 kept runs each; walls include both builds):

| instrument | run | start load | bare p50 | platform overhead p50 | app overhead p50 | wall |
|---|---|---:|---:|---:|---:|---:|
| warm-up pairs, no prime | baseline 1 | 1.84 | 333.72 | 23.67 | 8.91 | 28 s |
| warm-up pairs, no prime | baseline 2 | 2.06 shell, gate passed | 335.00 | 21.21 | 12.78 | 27 s |
| warm-up pairs, no prime | baseline 3 | 1.98 | 335.37 | 34.20 | 11.68 | 27 s |
| prime, rotation shifted (superseded) | val1 | 1.89 gate, intra-run spike 5.5-6.3 | 326.06 | 35.92 | 8.78 | 30 s |
| prime, rotation shifted (superseded) | val2 | 1.91 gate, intra-run spike to 6.9 | 323.26 | 34.17 | 20.56 | 30 s |
| prime, rotation shifted (superseded) | val3 | 1.99 shell, env ceiling 3.0 | 325.74 | 38.43 | 19.46 | 30 s |
| prime, rotation shifted (superseded) | val4 | 2.09 shell, env ceiling 3.0 | 335.07 | 26.99 | 17.68 | 30 s |
| prime, rotation restarted (current) | val5 | 2.80 shell, env ceiling 3.0 | 332.29 | 30.95 | 14.05 | 29 s |
| prime, rotation restarted (current) | val6 | 2.86 shell, env ceiling 3.5 | 334.93 | 34.65 | 10.84 | 30 s |
| prime, rotation restarted (current) | val7 | 3.49 shell, env ceiling 3.5 | 326.62 | 29.72 | 9.46 | 30 s |

The current instrument's three readings span 4.6 ms on app overhead (14.05, 10.84, 9.46) and
4.9 ms on platform overhead, inside the 10 ms metric; with the baseline trio, whose kept
sequence the current instrument preserves by construction, six readings span 8.91-14.05 ms.
The shifted-phase prime runs read app overhead 17.68-20.56 in three of four runs with pooled
bare slot-1 kept medians of 315.1-322.9 ms against 333.7-335.8 baseline (val5's restarted slot-1
median is 332.3, val6's 319.8, val7's 326.6, so the slot effect is suggestive rather than settled;
the restart stands on construction, not on that slot). Contamination labels: val5-val7 ran under
raised `STARTUP_BUDGET_MAX_LOAD` ceilings because ambient load stayed at 2.3-3.5 through the
validation window (owner's Brave renderer, sibling lanes and system daemons; natural-gate
refusals at 2.00, 2.07, 2.32 and 2.47 recorded, no samples taken), and val1/val2 passed the
default gate then spiked intra-run. Every sample carries its own conditions snapshot, and the
kept runs' per-round values are in the lane record (`docs/agents/startup-swing.md`).

The largest crust-owned row left is module evaluation of the runtime graph, now 100 modules for
the fixture and 77 for the crust entry after `#218`, against 266 before. Still to be shown: whether
any of it reaches the first frame, given bytecode's 14 ms did not.

## 7. What would make the number wrong again

**The load gate.** Only the start reading gates: over 2.0 refuses with exit 2, the end reading is
recorded but never refuses, since the run raises it. The same tree read 37.31 ms loaded and 12.36
quiet, so a number without its start reading proves nothing.

**The pairing.** Arms must be interleaved with alternating order. Unpaired p50s drift, and a 5-run
pair once disagreed in sign with the direct pairing (`16-startup-floor-launch.md`). WebKit warms
per client kind (bare and platform share one kind, the compiled app is the other), so a warm
floor against a cold app inflates the difference, and `roundLaunches` removes it by discarding
the first of each arm's two launches per round. The budget also discards the whole first round
(`PRIME_ROUNDS` in `startup-budget-plan.ts`, 6 launches, about 2-3 s), so session-start costs
never reach the kept set.

**The app arm being a compiled build.** A dev-mode TypeScript entry is not what a user starts:
it imports the runtime graph, takes the harness snapshot and may TinyCC-compile the shim. The
shipped arm does none of that, and -86.4 to -39.2 is this check applied once.

**The floor default.** `bare-launch`, never `bare-inline`: the old floor skips
`finishLaunching` and the menu, about 18 ms of work crust must do, and charges it to crust.
`--floor bare-inline` stays selectable for comparison only.
