# Startup: what is inside the first pump tick

Measured 2026-12-09 in the worktree `~/dev/worktrees/crust/startup-pumptick`, branch
`perf/startup-pumptick`, on top of `origin/main` (`152a8f2d`). The objective is crust's own
startup overhead under 10 ms, and this lane answers one row of the attribution: the first
pump tick, 23.3 ms p50 in the app arm.

**Verdict: the first tick is 22.6 ms p50 wall and 14.4 ms p50 CPU over six clean runs. Of
that, AppKit's one-time lazy loading on the first event service is the cost, not crust
code and not bun:ffi. Nothing in it is avoidable, and no code changed.**

## Method

- The arm is `bun scripts/perf/startup-app.ts measure`, the real `startApp` fixture whose
  window is never activated (`testing.activation: "none"`, `app.activate: "never"`) and
  stays on the current Space. No window took focus, no OS screenshot, no synthesized
  input.
- A temporary, env-gated (`CRUST_PUMP_SPLIT=1`) split was added to `shim_pump` in
  `src/platform/darwin/shim/app.c`, to `src/platform/darwin/pump.ts` and to the bridge
  request log. It was reverted before this commit; the tree is `origin/main` plus this
  report.
- Each mark records wall time (`CFAbsoluteTimeGetCurrent`) and thread CPU time
  (`clock_gettime(CLOCK_THREAD_CPUTIME_ID)`, verified thread-only with a pthread probe:
  0.01 ms on the main thread while a second thread burned 210 ms).
- Six runs at one-minute load 1.88 to 1.97, `contaminated=false` in every sample JSON,
  the top process 26.8 percent (`opencode`), and no other startup measurement running.
  Three earlier pilot runs at load 2.2 to 4.5 were discarded as contaminated.

## The split of the first tick

p50 of six clean runs. Phases are consecutive marks inside one `shim_pump` call.

| Phase | wall ms | CPU ms |
|---|---:|---:|
| pool create and init | 0.003 | 0.003 |
| mode default check | 0.001 | 0.001 |
| `sharedApplication` | 0.000 | 0.000 |
| enter painting check | 0.000 | 0.000 |
| painting counter (`ticks < 120`) | 0.000 | 0.000 |
| remainder after painting, to the next mark | **20.297** | **12.984** |
| `nextEventMatchingMask:untilDate:inMode:dequeue:` | 2.337 | 1.300 |
| `CFRunLoopRunInMode(mode, 0.00025, 0)` | 0.002 | 0.001 |
| **tick total** | **22.616** | **14.403** |

- **Entering the run loop** (pool, mode, `sharedApplication`): 0.004 ms.
- **The window, Space and painting read**: zero on this tick. `shim_any_window_painting`
  returns from its tick counter before touching `NSApplication.windows`, any window, or
  its occlusion state, for the first 120 ticks.
- **Draining events**: 2.3 ms for the dequeue, then 0.002 ms each for `sendEvent:` and
  `updateWindows` when an event came back.
- **FFI marshalling**: negligible. In isolation, a `ptr` argument and `i32` return cost
  40 microseconds on the first call and 12.7 ns per call after that
  (`shim_on_main_runloop` through `bun:ffi`). The 23.3 ms is not a Bun-versus-native floor.

The 20.3 ms remainder sits between the painting check's return and the next mark, an
interval whose only code is a return, one static store and a mark. Its CPU is real and
repeated (12.8 to 13.2 ms in every run), so it is the thread's accumulated work surfacing
at a mark boundary, not a property of those three statements. The framework loading below
is the work that consumes it.

## What the first tick pulls in that later ticks do not

The dyld image count rises from 1160 to 1162 during tick 0, stays flat during tick 1, and
rises 1162 to 1165 during tick 2, identically in all six runs:

- tick 0: `ScreenTime.framework`, `FamilyControlsObjC.framework`
- tick 1: nothing
- tick 2: `SafariSafeBrowsing.framework`, `LinkSecurity.framework`,
  `AccessibilityBundles.framework`

These are AppKit and WebKit system frameworks, pulled in during this tick, whose only
crust-side calls are the pool pair, `sharedApplication`, `nextEventMatchingMask:`,
`sendEvent:`, `updateWindows` and `CFRunLoopRunInMode`. In an in-process probe with no
window (`shim_pump` called six times from a plain Bun script), the first call alone
loaded 548 images (588 to 1136), 40.3 ms wall and 16.5 ms CPU. The windowed app has
already loaded most of that during window creation, which is why its first tick is
2 frameworks rather than 548.

So the first tick is a warm-up of the run loop and event stack, and later ticks pay none
of it. The frameworks are Apple's, not crust's: no crust code runs inside the tick
beyond the call into the shim.

## Blocking, and whether the tick is on the path

- Ticks 1 and 2 are 9.5 and 8.6 ms p50 wall, but the dequeue inside them is 9.1 ms wall
  against 0.3 ms CPU (tick 1): they spend the interval waiting inside AppKit with almost
  no CPU. That wait is AppKit and WebKit work, not crust overhead.
- The first tick ends at process time 273.9 ms p50 and the document request is served
  by the bridge at 401.9 ms p50 (the second `GET /`, after the token redirect), so the
  tick finishes 128 ms before the page needs the main thread. That gap is the row the
  attribution calls "wait for document request".
- A deliberate 100 ms first-tick delay moved the document serve 401.9 to 490.3 and
  first frame 436.0 to 529.6 (three runs, same load window). Most of a first tick's
  duration is therefore on the path at the 100 ms scale, though the real tick is 22.6 ms
  and the saving at that size is not proven by this experiment. It does show the main
  thread must be free when the request lands.

## What is avoidable

Nothing measured. The tick contains one FFI call to crust's own shim and AppKit event
servicing; the one-time framework load is AppKit's own event-service cost, so it is not
crust-specific. The only speculative saving is warming the event stack earlier,
overlapping it with WebKit's web-process start, and that needs its own implementation and
paired measurement, so it is recorded as a follow-up, never as a win.

## Gates

- `bun check`: PASS, no type errors in 1,768 files.
- `bun run check:lines`: PASS, no file exceeds 200 lines.
- Targeted tests, none starting AppKit: `pump-cadence`, `pump-pool`, `pump-event-service`,
  9 pass, 0 fail across 3 files.
- Not run, the owner is at the machine: the full suite and every e2e.
