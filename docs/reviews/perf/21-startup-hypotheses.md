# 21: where the unexplained startup milliseconds can hide

Twelve primed readings span 8.91 to 26.97 ms p50, median 16.23; the two at a valid launch load read 20.42 and 18.19 (`17-startup-objective.md` section 6). Crust's instrumented phases sum to about 7.3 ms, none above 2.4 ms, so 9 to 13 ms sits between the phase table and the paired difference against the bare floor. This lane reads records and boot code only: no measurement, no change proposed. Ranges below are bounds the cited records allow, not shares of the gap.

## What is already ruled out

- TinyCC shim compile at launch: shipped arm dlopens a prebuilt in 0.29 to 0.76 ms in harness
  context; the budget refuses a compiled shim (`17-startup-objective.md` section 4;
  `19-startup-shim-split.md`).
- Shim symbol resolution: 93 symbols cost about 0.3 ms over a 1-symbol floor; lazy variant gained
  0.1 to 0.3 ms and was rejected (`19-startup-shim-split.md`).
- Selector preflight checks: 0.06 to 0.07 ms for all 105 once classes register; the 2.1 ms span
  is first-touch realisation the sends pay anyway (`20-startup-prep.md`).
- Window-prep head items over 0.5 ms: largest is `addSubview:` at 0.421 ms, an AppKit send;
  crust-owned media dlopen plus first-mouse install sum under 0.5 ms (`20-startup-prep.md`).
- Request preparation at `loadRequest:`: construction 0.026 ms, selector registration 0.001 ms
  (`startup-loadissue/report.md`).
- User script parse, exec, install, world creation: exec 0 to 1 ms, +68,000 byte padding flat,
  none versus both inside noise (`18-startup-userscripts.md`).
- Inline document as a frame win: first frame 42 ms p50 later, 0 of 10 pairs
  (`18-startup-inline2.md`).
- Module body self time before entry: sum 0.37 ms, largest module under 0.035 ms
  (`20-startup-eval2.md`); the wall gap between stamps is hypothesis 5.
- Deferring `finishLaunching` or the menu: first of the pair pays 10 to 13 ms, deltas in noise
  (`17-startup-objective.md` section 5).
- Mounts after first painted turn: deciding ABBA run +3.8 ms median on frame, no arm separated
  (`17-startup-objective.md` section 5).
- Crust code in the first pump tick: 20.3 ms remainder is AppKit lazy loading, two frameworks on
  tick 0 in the windowed app (`15-startup-pumptick.md`); placement is hypothesis 1.
- Fresh process pool, scheme handler, activation policy standalone: +7, -13, -32 ms against a
  21 ms control spread, n=6 contaminated (`10-startup-bare.md`); combined state is hypothesis 8.
- Bridge bind standalone: 1 ms row, bind-after-create inside noise (`10-startup-bare.md`);
  queueing behind a busy JS thread is hypothesis 4.
- Fixture Space placement and harness hold (118.3 ms, removed), floor skipping launch finish (about 18 ms, `bare-launch` default), per-kind WebKit warming in kept set (`roundLaunches` plus `PRIME_ROUNDS`), pairing arithmetic (archived audit +29.9 paired against +27.4 arm difference), missing bytecode (entry 18.6 to 4.6 ms): `17-startup-objective.md` sections 2, 4, 6 and 7; `13-startup-navfirst.md`; `16-startup-floor-launch.md`; `startup-budget-plan.ts`.

## Where the unexplained milliseconds can hide

### 1. First-tick placement: serial in crust, overlapped in the floor. Plausible 5 to 15 ms net.

Mechanism: crust starts the pump in `beginLaunch`, before `openWindows`, so the first `shim_pump`
tick (22.6 ms p50 wall, 20.3 ms remainder of AppKit lazy loading, `15-startup-pumptick.md`) runs
serially before the window exists, before `loadRequest:`, before the web process can start. The
floor drains its run loop only in the poll loop after load issue (`startup-bare.ts` lines 116 to
120), overlapping its equivalent first drain with the roughly 233 ms web-process start. A
deliberate 100 ms first-tick delay moved document serve by 88 ms and first frame by 94 ms in the
pumptick lane, so placement propagates near 1 to 1 at frame scale; the real tick's size is
unproven there.

Must be true: the floor pays the same event-service loading after load issue, and crust's tick
remainder is not already paid serially inside its window-creation segment, which follows the tick.

Test, probe branches only: bare side first, cheaper. A `bare-launch` variant draining the run
loop once before `bare_create` (existing `bare_pump`), paired interleaved against `bare-launch`
over 11 rounds; confirms if its total rises 5 ms p50 or more, kills below 1 ms. Crust side: probe
build starting the pump after `openWindows`, 12 interleaved rounds, same thresholds (rule in
`src/app.ts` `run()` lines 147 to 150; `src/app-loop.ts` `beginLaunch` lines 180 to 187;
`src/platform/darwin/pump.ts`; `src/platform/darwin/shim/app.c` `shim_pump`;
`scripts/perf/startup-bare.c` `bare_pump`).

### 2. Pump cadence quantization and anchor asymmetry. Plausible 3 to 8 ms.

Mechanism: crust services the Cocoa run loop only on pump ticks re-armed every 16 ms
(`PUMP_INTERVAL_MS`, `src/app-types.ts`; `setTimeout(step, interval)`, `pump.ts` line 94; one
0.25 ms run-in-mode per tick, `shim/app.c` line 173). First presentation needs a display cycle
driven from that run loop, so the frame can wait a uniform 0 to 16 ms for the next tick (mean
8 ms). The floor drains every 5 ms and detects the painted title on that poll, so its wait is
0 to 5 ms and its span ends at detection. Anchors differ too: app total ends at the page's own
`firstRafAt`, floor total at driver detection (`main.ts` lines 118 to 126; `startup-bare.ts`
line 121).

Must be true: no display-link or Mach source wakes crust's run loop between timer ticks.

Test: probe build with pump interval 4 ms against 16 ms, same fixture, 12 interleaved rounds on the after-snapshot origin; confirms at paired p50 frame delta 3 ms or more with document-served unmoved, kills below 1 ms. `CRUST_PUMP_STATS` records durations, not tick times, so kept samples cannot settle this. Ledger tension: section 6 of `17-startup-objective.md` reads document-to-first-frame as shared (233.7 against 234.0 ms); that equality bounds hypotheses 2, 4 and 6 combined only if floor detection lag and start-anchor differences do not mask it.

### 3. The `loadRequest:` send delta inside identical work. Recorded at 2.6 to 3.6 ms.

Mechanism: crust's send span reads 26.57 ms against the floor's 23 to 24 ms for the same call
(`startup-loadissue/report.md`). Preparation inside the span is 0.026 ms and ruled out above, so
the delta sits in WebKit-side state: crust's webview carries the shared configuration with the
`crust-net` scheme handler primed and two user scripts copied at creation
(`webview-configuration.ts` lines 24 to 33); the floor's is stock. Must be true: the delta repeats
under one clock and one anchor pair, since the recorded comparison crosses crust nanosecond marks
against the floor's millisecond segment, whose start mark sits after `bare_create` returns.

Test: add a bare arm, flags 32 plus 2 plus 8 (launch, scripts, scheme), bridge URL load, paired
interleaved against `bare-launch` over 11 rounds, reading only `windowCreated` to `loadIssued`
in the one driver; confirms at paired p50 segment delta 2 ms or more, kills below 1 ms. Path:
`src/platform/darwin/shim/webview.c` marks 8 to 10; `scripts/perf/startup-bare.c` lines 62 to 105
and `bare_load_url` lines 168 to 175.

### 4. HTTP document queueing behind the JS thread. Plausible 0 to 5 ms at first frame.

Mechanism: the bridge is `Bun.serve` on the app's JS thread (`src/bridge/server.ts` lines 99 to
105). First navigation pays two loopback round trips (seed GET answered 302 with a minted
document token, then the serving GET, `src/bridge/server/handler.ts` lines 73 to 91) and
`documentResponse` rebuilds the bootstrap source, stamps inline scripts and mints a nonce per
response (`src/bridge/server/assets.ts` lines 167 to 190). Handler execution is near 0.1 ms, so
the cost that reaches milliseconds is queueing behind a synchronous JS stretch (menu tail, mount
evaluation, a pump tick). The inline experiments bound the net: document about 5 ms earlier
inline at first script (`18-startup-inline2.md`), frame later, because the round trip overlaps
warm-up.

Must be true: the document GET lands during a synchronous JS stretch in at least half of kept
launches.

Test: probe stamps at `serveDocument` entry and exit over 12 fresh fixture launches, with a
receive stamp at `Bun.serve` so queueing and execution price separately; confirms if either reads
2 ms p50 or more, kills under 0.5 ms. Zero-launch screen first: kept samples carry `docServedAt`
and `runReturned`; if the document serves well after mounts end in nearly all kept samples,
queueing behind mounts is dead and only per-response rebuild cost remains for the stamps to
price. Path: `handler.ts` `serveDocument`; `assets.ts` `documentResponse`;
`src/bridge/client/bootstrap.ts`; `src/runtime.ts` `startBridgeFor` lines 83 to 138.

### 5. Accounting gaps around the native origin. Plausible net 0 to 4 ms, sign mixed.

Mechanism: the phase table starts at `shimLoaded`, the dlopen constructor stamp. Outside every
named phase but inside the measured difference sit three spans. `conditionsDone` to `shimLoaded`
carries bridge bind, logger setup and the `run()` preamble (`src/app.ts` lines 140 to 147) with
no `bare-launch` counterpart. The snapshot both arms pay differs by paired p50 2 ms, range 0 to
5 (`17-startup-objective.md` section 3), and headline overhead uses the process-start origin.
Fixture only: the snapshot await yields before `app.run()`, so fallback mount and crash-unit
dlopen land in the shim span, 1.12 to 1.63 ms of first-unit load (`20-startup-eval2.md`),
corrected out of the 7.3 ms sum but still inside measured fixture overhead. Offsetting:
`entryFirstLine` reads faster in the app arm than the floor's `firstLine` (warm 5.3 to 6.4 ms,
`20-startup-eval2.md`, against about 8 ms bare), worth roughly -2 ms.

Must be true: the origin gap medians at least 2 ms in kept samples, or the snapshot difference
reproduces at p50 2 ms in the headline runs.

Test, no launches: paired median of `nativeOriginOffsetMs` minus `marks.conditionsDone` over
kept native-mark samples (`scripts/perf/startup-app-sample.ts` lines 78 to 79; calibration bound
roughly plus or minus 1 ms per `startup-native-marks/report.md`), and `appOverheadP50` minus
`appAfterSnapshotOverheadP50` from the same runs' budget summaries, which is the snapshot
difference by construction (`startup-budget-summary.ts` lines 154 to 170). Kills under 1 ms both.

### 6. Mounts gating the document or the pump. Plausible 0 to 4 ms, ordering evidence against.

Mechanism: after `openWindows`, `runMounts` imports the darwin plugin graph and builds adapters
before `ready` (`src/app.ts` lines 150 to 158; `src/runtime.ts` lines 146 to 160). Stamped
modules grow from 224 before entry to 452 by first frame (`20-startup-eval2.md`); that graph's
wall is the same order as the pre-entry graph's 4.1 ms. Synchronous stretches in it delay the
bridge handler and pump ticks if the document request or display cycle lands inside one. Must be
true: `docServedAt` falls inside the mount window in kept runs. Warmup samples on record show
the opposite order (`readyEvent` and `runReturned` well before `docServedAt`, web process still
spawning).

Test, kept samples only, no launches: per sample compare `marks.runReturned` with page anchor
`docServedAt`. Kills if `runReturned` precedes `docServedAt` by over 20 ms in at least 90
percent of kept samples; only a reversed ordering earns probe stamps around each mount in
`src/app-loop.ts` `runMounts` lines 133 to 138. Path: `runMounts`; `runtime-plugins-darwin.ts`;
`scripts/perf/fixtures/startup-app/probe.ts`.

### 7. Web-process work the inline floor never triggers. Plausible 0 to 3 ms.

Mechanism: the floor page is one inline script registering a rAF callback. The app document
carries the 17,336 byte inline bootstrap (`bootstrapSource`, `bootstrap.ts` line 73) ahead of the
page script, executes it at document start and opens the events stream from it. The two user
scripts are ruled out above, but no record on main pads or removes the bootstrap itself;
`18-startup-userscripts.md` line 5 cites a bootstrap lane whose record is not on main. Separately,
the primed scheme handler may make WebKit attach its networking process at first load, which the
inline floor may never spawn. Must be true: bootstrap parse and exec, or that attach, takes at
least 2 ms of load-to-frame and does not fully overlap web-process start.

Test: userscripts method on the bootstrap, in the bare HTTP arm with the fixture page. Three
variants interleaved over 11 rounds: bootstrap as served, bootstrap emptied, bootstrap padded by
68,000 bytes. Read `responseStart` to first page script from the page anchors. Confirms if
empty-versus-real moves p50 segment by 2 ms or more, or padding moves it beyond noise; kills if
all three read within 1 ms. The scheme-handler half is priced by hypothesis 8.

### 8. The floor is not the same launch. Share unbounded until measured.

Mechanism: `bare-launch` pays launch finish and a minimal menu, closing the honest 18 ms hole.
It still skips: HTTP document with 302, bootstrap and both user scripts, primed scheme handler,
bridge bind and token mint, single-instance claim, logger setup, config validation, Auto Layout
constraints with `setWantsLayer:` (`window-create.ts` lines 107 to 133; the floor sets frame
plus autoresizing mask), media and first-mouse installs, and the 16 ms pump cadence. It launches
accessory where crust sets regular (`startup-bare.c` lines 56 to 59), tested standalone inside
noise. The floor pays rows no shipped app pays: driver snapshot, and a `cc()` segment after its
own snapshot mark (`startup-bare.ts` lines 50 to 70) that neither budget origin removes. The
fixture arm pays probe-only rows: snapshot await before `run()`, occlusion disable and
off-active-Space wake after it (`main.ts` lines 89 to 105), SkyLight compile on the wake guard's
first call (`probe-space.ts` lines 106 to 113).

Must be true: the skipped WebKit-side state, summed, accounts for at least half the gap inside
the floor's own segments, making that part floor definition rather than crust work.

Test: one combined bare arm through the existing driver, flags 32 plus 2 plus 8, bridge running,
fixture page by URL, paired interleaved against `bare-launch` over 11 rounds under
`startup-budget-plan.ts` discipline. Read segments `windowCreated` to `loadIssued` and
`loadIssued` to `firstRaf`. Confirms a fairness share at 5 ms or more of total closed; kills
below 2 ms, leaving the gap on the crust JS thread (hypotheses 1, 2, 5). Path:
`scripts/perf/startup-bare-arms.ts` lines 20 to 44; `scripts/perf/startup-bare.ts` lines 88 to
137; crust counterparts in `window-create.ts` and `webview-configuration.ts`.
