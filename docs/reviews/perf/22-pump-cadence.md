# 22: pump cadence gates first paint

Hypothesis two in `21-startup-hypotheses.md` lines 60 to 73 is that first paint waits for the next darwin pump tick, so a 16 ms cadence can quantize the frame by up to one interval. This record states the mechanism, the strength of the evidence for it, and the contracts of the two dials implemented on `perf/startup-pump` to test it. It carries no measurement of either dial.

## Mechanism

- The steady interval is `PUMP_INTERVAL_MS = 16` (`src/app-types.ts:118`), passed to `platform.pump` in `src/app-loop.ts:183`. The darwin platform wires that interval to a tick that calls `shim_pump` with the default run-loop mode (`src/platform/darwin/platform.ts:88-90`).
- The pump is a self-rearming `setTimeout` chain, not a repeating interval or a run loop left running (`src/platform/darwin/pump.ts:1-6`). Each step runs the tick, then re-arms itself with `timer = setTimeout(step, interval)` (`src/platform/darwin/pump.ts:131-146`, `src/platform/darwin/pump.ts:164`).
- Inside one tick, `shim_pump` dequeues one event with a nil deadline (`src/platform/darwin/shim/app.c:164-166`). A queued event goes through `sendEvent:` and then `updateWindows` (`src/platform/darwin/shim/app.c:167-171`). With no event it instead takes one 0.25 ms slice, `CFRunLoopRunInMode(mode, 0.00025, 0)` (`src/platform/darwin/shim/app.c:172-173`; the choice and its history are at `src/platform/darwin/shim/app.c:77-83`).
- Between ticks the chain is only a pending Bun timer. The main thread is not inside `nextEventMatchingMask:untilDate:inMode:dequeue:` or `CFRunLoopRunInMode` at that point, so a display-link callback or a Mach source that fires then has no running run loop to service it. It waits until the next tick enters the run loop. Hypothesis two names this as its must-be-true condition (`21-startup-hypotheses.md:71`); the code shows no other run-loop entry in the pump path, but no record measures a source arriving between ticks.
- Paint work is reached only from inside that tick. The pump comment states that paint work, including layer commits, happens only inside `shim_pump`, so the wait for the next tick quantizes first paint (`src/platform/darwin/pump.ts:19-23`). The shim comment adds that `CFRunLoopRunInMode` alone does not draw, and a queued event still goes through `sendEvent:` and `updateWindows` (`src/platform/darwin/shim/app.c:82-83`). In the event branch the draw call is explicit. In the empty branch it is reached only through the sources the 0.25 ms slice services while `shim_pump` is on the stack.

## Evidence, at its actual strength

- `05-pump.md` lines 67 to 71 record the reason the run-loop call was kept:
  removing it entirely was not retried because the same shim file records a
  blank window when the run loop is not serviced. That is a recorded
  observation carried as a warning, not an ablation measured in that lane.
  It supports "servicing the run loop matters" and does not price cadence.
- `15-startup-pump.md` lines 54 to 77 is a paired measurement of placement,
  not of interval. Starting the pump at launch instead of after `ready`
  gave first frame p50 494.1 ms against 515.1 ms, a 21.0 ms fall, about
  23 to 24 ms on the mean without the warm-up pair, negative in 11 of 11
  remaining pairs. Document served moved earlier by a similar amount and
  `ready` moved later, so the gain reads as pipeline progress while mounts
  run. The interval was unchanged in that lane (`15-startup-pump.md:93`).
  It proves tick servicing on the critical path matters. It does not prove
  that 4 ms beats 16 ms.
- The 0 to 16 ms wait with an 8 ms mean is arithmetic, not a measured
  distribution. If the moment paint becomes ready is uniform against a
  16 ms tick phase, the wait for the next tick is uniform on 0 to 16 ms
  with mean 8 ms, and the same-turn case, where the ready event is already
  handled inside the tick that is running, sits at 0. No tick-time or
  arrival-phase distribution was measured at a valid load.
  `CRUST_PUMP_STATS` records tick durations and counts, not tick times
  (`src/platform/darwin/pump.ts:68-71`, `src/platform/darwin/pump.ts:148-161`),
  and `21-startup-hypotheses.md:73` states kept samples cannot settle this
  from durations. The same section notes the tension that
  document-to-first-frame read as shared in
  `17-startup-objective.md` section 6, which bounds this hypothesis
  combined with its neighbours only if detection lag and anchor
  differences do not mask it.

## The two dials as implemented

Both dials are env-gated and off by default. The darwin platform reads them
once, when its pump is constructed, and only the exact value `"1"` enables
either one (`src/platform/darwin/platform.ts:33-38`).

### Deferral: `CRUST_DEFER_FIRST_PUMP_TICK`

- Contract: park the first tick instead of running it synchronously inside
  `start`, so the first drain can overlap the web process starting instead
  of preceding the window (`src/platform/darwin/pump.ts:52-58`).
- Mechanism: with deferral on, `start` stores the step as `pendingStep` and
  runs nothing (`src/platform/darwin/pump.ts:166-171`). The release point is
  in `DarwinPlatform.createWindow`, after `createNativeWindow` returns and
  the window is tracked, which is after the load was issued inside window
  creation (`src/platform/darwin/platform.ts:117-123`).
- Release schedules, never runs inline: `releaseFirstTick` clears the
  pending step and the fallback timer, then arms the step at 0 ms
  (`src/platform/darwin/pump.ts:97-106`). A second release is a no-op,
  because the step clears `pendingStep` when it runs
  (`src/platform/darwin/pump.ts:133`), so later windows start no second
  chain (`src/platform/darwin/pump-first-tick.test.ts:69-73`).
- Fallback: a launch that never creates a window still gets its first tick
  at `FIRST_PUMP_TICK_FALLBACK_MS = 100`
  (`src/platform/darwin/pump.ts:16`, `src/platform/darwin/pump.ts:168`).
  The constant sits far past a launching app's first window, so a real
  launch releases on its load and only a windowless one rides the fallback
  (`src/platform/darwin/pump.ts:10-15`).
- From the first tick on, the normal cadence chain takes over unchanged
  (`src/platform/darwin/pump.ts:56`, tested at
  `src/platform/darwin/pump-first-tick.test.ts:65-67`).

### Fast boot: `CRUST_FAST_BOOT_PUMP`

- Contract: tick at the boot interval for the first `BOOT_TICK_COUNT`
  ticks, then hand over to the steady interval
  (`src/platform/darwin/pump.ts:59-65`).
- Constants: `BOOT_PUMP_INTERVAL_MS = 4` and `BOOT_TICK_COUNT = 120`
  (`src/platform/darwin/pump.ts:25-26`). The platform passes the boot
  interval only when the env dial is `"1"`, and `undefined` otherwise
  (`src/platform/darwin/platform.ts:37-38`).
- Mechanism: `start` sets `bootTicksLeft` to 120 when a boot interval is
  present and to 0 when it is not (`src/platform/darwin/pump.ts:129`).
  Each step decrements it once, and the chosen interval is the boot
  interval while ticks remain, then the steady interval
  (`src/platform/darwin/pump.ts:139-146`). There is no separate release
  call: the boot stretch begins at `start`, and its first tick is the
  synchronous first step, or the parked step when deferral is also on
  (`src/platform/darwin/pump.ts:166-171`).
- The 120 tick count mirrors the shim startup grace,
  `SHIM_STARTUP_TICKS 120` in `src/platform/darwin/shim/app.c:118`, by
  design, so the fast stretch covers the same launch window the shim
  already treats specially (`src/platform/darwin/pump.ts:18-24`).

### Shared: what `stop` clears, and occluded backoff

- `stop` clears every piece of scheduled state: `running` goes false,
  `pendingStep` is dropped, `bootTicksLeft` is zeroed, the cadence timer is
  cleared, and the fallback timer is cleared
  (`src/platform/darwin/pump.ts:87-95`). A parked first tick therefore
  cannot fire after `stop`, and a later `releaseFirstTick` finds nothing
  pending (`src/platform/darwin/pump-first-tick.test.ts:99-117`). A restart
  through `start` reapplies both dials from the pump options, including a
  fresh boot stretch (`src/platform/darwin/pump.ts:129`,
  `src/platform/darwin/pump-boot-interval.test.ts:103-125`).
- Occluded backoff wins over both boot and steady intervals. The shim
  returns -1 only on the empty-event branch when no window is painting
  (`src/platform/darwin/shim/app.c:172-175`), and the interval choice puts
  the slow interval first: status -1 takes `slowMs`, whose default is
  `OCCLUDED_PUMP_INTERVAL_MS = 100`
  (`src/platform/darwin/pump.ts:8`, `src/platform/darwin/pump.ts:111`,
  `src/platform/darwin/pump.ts:141-146`). The event branch still returns 1,
  so events are serviced on that tick regardless; the backoff gates paint
  work, not the event loop (`src/platform/darwin/shim/app.c:158-162`).
- An occluded tick still consumes one boot tick, because the decrement
  happens before the interval choice (`src/platform/darwin/pump.ts:139-146`).
  The next painting tick resumes the boot interval if any remains
  (`src/platform/darwin/pump-boot-interval.test.ts:81-101`).
- The shim suppresses its own painting verdict for its first 120 ticks and
  fails open (`src/platform/darwin/shim/app.c:112-122`), so a -1 from the
  painting check is not expected during the boot stretch. The JS boot
  counter and the shim tick counter are separate counters that mirror each
  other's count by design, not one shared clock.
- While the first tick is parked under deferral there is no tick status at
  all, so no occluded decision exists until release or the 100 ms fallback
  runs the step. After that first tick the precedence above applies.

## What would falsify the hypothesis

The test harness is `scripts/perf/startup-pump-ab.ts`: a 2 by 2 crossing of
deferral and fast boot over one compiled binary, cells rotated every round
(`scripts/perf/startup-pump-ab.ts:1-11`, `scripts/perf/startup-pump-ab.ts:27-32`).
Its own header states the verdicts: deferral reads native-mark order, and
cadence reads the app total and after-snapshot totals falling, not marks
merely shifting (`scripts/perf/startup-pump-ab.ts:5-6`). A run only counts
at a valid load: the script refuses with exit 2 and no launches when the
start load is over 2.0 (`scripts/perf/startup-pump-ab.ts:115-120`), and it
records the load before every launch
(`scripts/perf/startup-pump-ab.ts:97-101`).

Must move for the hypothesis to stand:

- Deferral exercised: in the `defer` and `both` cells,
  `firstPumpEntered` falls after `loadRequestIssued`, reported per cell as
  `firstPumpAfterLoad` over `n`
  (`scripts/perf/startup-pump-ab.ts:149-159`). Without that ordering the
  dial was never exercised and the run proves nothing either way.
- Cadence totals fall: in the `fast` and `both` cells, paired `totalMs`
  against the same round's control and the `afterSnapshotMs` p50 both
  improve (`scripts/perf/startup-pump-ab.ts:143-159`). Hypothesis two's
  own probe scale is a paired p50 frame delta of 3 ms or more to confirm
  and under 1 ms to kill, with document-served unmoved
  (`21-startup-hypotheses.md:73`).
- The frame segment shrinks: `loadRequestIssued` to
  `firstFrameReportReceived` p50 falls in the `fast` and `both` cells
  (`scripts/perf/startup-pump-ab.ts:40`, `scripts/perf/startup-pump-ab.ts:161-165`).
  That segment is where a tick wait after the load sits.

Kills the hypothesis:

- The total staying put while segments only shift. If `totalMs` and
  `afterSnapshotMs` paired p50s are unchanged, under 1 ms of improvement,
  while `appLoadDone` to `firstPumpEntered` or to `loadRequestIssued`
  shrinks and `loadRequestIssued` to `firstFrameReportReceived` grows by
  the offsetting amount (`scripts/perf/startup-pump-ab.ts:34-41`), the
  marks moved and the frame did not come earlier. Cadence quantization on
  the critical path is dead, whatever the segment table shows.
- The post-load segment is unchanged in the `fast` cells while ticks run
  at 4 ms for 120 ticks. Then the wait the interval was supposed to remove
  was never charged after the load, and the same-turn or between-tick
  servicing assumption is wrong for first paint.
- `loadRequestIssued` moves earlier by the same amount as the first frame
  and the post-load segment does not move. That is earlier pipeline
  progress of the kind `15-startup-pump.md` measured for placement, not a
  cadence effect, and the cadence reading of the hypothesis falls.
- Totals rise in the `fast` cells. A shorter interval that spends its
  saving on more ticks inside the boot stretch and leaves `totalMs` later
  kills the benefit even if an intermediate mark moved earlier.

No accepted run exists for either dial: `scripts/perf/startup-pump-ab.ts:117-119` refuses exit 2 before any launch when start load is over the 2.0 gate (`REFUSED load ... over 2.0 gate; no launches made`), so this record is mechanism and contract, not a result.
