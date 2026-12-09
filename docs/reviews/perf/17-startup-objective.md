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

## 2. Five instrument corrections

Five readings were wrong for reasons that were not the app: each earlier reading had something that
was not crust, or not the app's steady state, inside the difference.

| Correction | Size | Why the earlier reading was wrong | Carried by |
|---|---:|---|---|
| Probe-only Space placement | 118.3 ms of a 209.5 ms app overhead | The fixture asked for `space: "own"` and the harness hold, work a default app never pays | `13-startup-navfirst.md`, main |
| TinyCC compile of the shim | 21.5 ms on the app arm | A checkout has no `dist/native`, so the shim compiles at launch; a built app dlopens it | `15-startup-attribution.md`, branch `perf/startup-attr2` |
| Floor that skipped `finishLaunching` | about 18 ms | The floor ordered its window after `NSApplicationLoad` alone, with no finish and no menu | `16-startup-floor-launch.md`, main |
| WebKit warming per client kind | 67 of 104 ms in the worst pair | A warm floor was paired against a cold app, or the reverse | PR #215 body, branch `perf/startup-tail`; no doc on main |
| Probe window on no active space | every run in that state, unmeasurable | The window was visible and its page loaded, but it landed on a space no display showed, so `rAF` never fired and the arm reported a page failure after 20 s | `46e88548`, main |

Each row's measurement, the pairs it rests on and the per-arm figures are in the document it
names; the table is the summary, not a substitute for them.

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

The objective is not met, and the clean-run spread straddles the target rather than meeting or
missing it.

| reading | p50 | p95 | floor p50 | app p50 | start load |
|---|---:|---:|---:|---:|---:|
| earlier | 13.08 | 132.65 | 404.00 | 410.30 | 1.96 |
| middle | 12.36 | 31.86 | 332.84 | 346.48 | 1.81 |
| latest, primed | 15.38 | 33.41 | 319.74 | 335.05 | 1.82 |
| with native marks | 19.10 | 32.03 | 325.23 | 346.62 | 1.96 |

Eight clean readings now span 8.91 to 19.10 ms p50, median 13.87, mean 14.32, standard deviation
3.31 and a range of 10.2 ms, so the run-to-run spread is wider than the distance to the target and
no reading here resolves 10 ms from 12. Three consecutive primed runs in one desktop state read
17.08, 12.33 and 17.75, which is the same band rather than a tightening one.

Three gate-clean runs of the primed instrument read 8.91, 12.78 and 11.68, so clean readings span
8.9 to 15.4 ms and the first row is not comparable: it predates the warm-up pairs.

The p95 fell fourfold without the app changing, which is `roundLaunches` plus `PRIME_ROUNDS`: a
kept launch always follows a discarded launch of its own kind, and the cold cost sits only in the
navigation-to-first-frame segment.

Bytecode did not move the number: entry 18.6 to 4.6 ms, app overhead 13.08 to 12.36. Hypothesis,
not finding: the frame is gated by WebKit's web process, the same shape as the inline-document and
paint-wait results.

The archive is partial: `--keep` writes warm-up samples and a summary, and measured samples are
still deleted after reading, so a figure is citable but its median cannot be recomputed.

**The swing, named (2026-12-09).** The first row predates the warm-up pairs. WebKit warms per
client kind: bare and platform share the bun kind, the compiled app is the other, and the old
rotation gave a warm platform against a cold floor, which is the `-4.95`. The cold cost lands only
in navigation-to-first-frame, never in shim, snapshot, bridge or `platform.start()`. Per-launch
evidence is in `docs/agents/startup-swing.md`.

Under warm-up pairs plus `PRIME_ROUNDS = 1` every kept launch is warm and session-start costs land
on discarded launches, since the rebuilt binary's first exec takes 24 to 26 ms to its entry line
against 4.3 to 7.8 warm. Adding the prime naively shifted the kept rotation by one and four
shifted-phase runs read app overhead 17.68 to 20.56 against a baseline near 11; indexing kept
rounds by rotation removes it. The prime costs about 2 s of wall, 29 to 30 against 27 to 28.

The nanosecond marks (`#228`) at last split the path, and no crust-owned phase exceeds 2 ms:
menu install 1.88, shim load 4.77, the rest under 2. The large spans are window and webview
creation at 18.8, 18.6 and 18.3 ms and WebKit's document-to-first-frame at 233.7 ms, which the
launch floor pays too, so the remaining overhead is inside shared platform work rather than a
crust phase a change could cut.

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
