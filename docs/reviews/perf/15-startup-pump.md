# Startup: the pump with the launch

Measured 2026-12-08 in the worktree `~/dev/worktrees/crust/startup-pump`, branch
`perf/startup-pump`, on top of `origin/main` (`97a7f3ef`, which carries the yield lane's
`14-startup-yield.md`), following that lane's mechanism section.

## The new order

Before, `App.run()` started the pump after `ready`:

1. shim load, `NSApplicationLoad`, `sharedApplication`, activation policy (`DarwinPlatform.start()`)
2. deep-link delegate installed (`installLaunchDeepLink`)
3. first window: `NSWindow`, `WKWebView`, Auto Layout, collection behaviour, `loadRequest`
4. `finishLaunching` and the default menu install, once (`finishAppKit`, as `createNativeWindow`'s `beforeShow`)
5. `orderFrontRegardless`, the key send, and activation when the config allows
6. mounts, `ready`, then the pump (16 ms timer) and the lifecycle watches

Now the pump starts at step 2, before the first window exists:

1. shim load, `NSApplicationLoad`, `sharedApplication`, activation policy
2. deep-link delegate installed
3. **pump started** (`beginLaunch`): one immediate Cocoa tick, then the 16 ms chain
4. first window: build, `loadRequest`, then `finishLaunching` and the menu install, then the raise
5. mounts, `ready`, lifecycle watches

If anything after step 3 throws, `run()` stops the pump before it closes the windows and
rethrows, so a failed launch cannot leave a timer keeping the process alive with no window.

`ready` keeps its meaning: it is emitted after every mount, and the pump emits no app event
at all. The pump orders no window and shows none; the first show is still `createWindow`'s
`raiseWindow`, and a run that never creates a window never shows one.

"Immediately after `loadRequest`" is not reachable from the app surface: `createNativeWindow`
is one synchronous call that issues `loadRequest`, then runs `beforeShow` (`finishLaunching`
and the menu), then raises the window, so no pump tick can run between them from any
placement. Starting the pump before `openWindows` is the closest the scoped files get, and
the first tick after that synchronous build lands in the mounts.

## Paired measurement

`bun scripts/perf/startup-app.ts measure --label startup-pump-ab<arm>-<n>`, the real
`startApp` fixture whose window sits on a Space no display shows and is never activated.
Twelve pairs, alternating which arm runs first, the two variants swapped by file copy
(A is `origin/main`, B is this branch). Load was read before every run: 1.94 to 1.96,
every run under the repo's 2.0 limit. Two runs had an end reading over it,
`startup-pump-abB-2` at 2.37 and `startup-pump-abA-11` at 2.20, so those two samples are
contaminated by the repo's own definition.

The document-served anchor is the page's own `performance.timeOrigin + responseStart`,
added to the app fixture's page as `docServedAt` (additive: `navAt`, `readyAt` and
`firstRafAt` are unchanged). Samples are committed beside this file as
`docs/reviews/perf/startup/startup-pump-ab{A,B}-{1..12}.json`.

| Arm | ready p50 | document served p50 | first frame p50 |
|---|---:|---:|---:|
| A, pump after ready | 361.1 | 478.5 | 515.1 |
| B, pump with launch | 374.7 | 456.5 | 494.1 |

Paired per-pair deltas (B minus A), first frame: -101.1, -18.3, -19.8, -39.4, -4.1, -42.5,
-24.0, -39.3, -15.7, -30.6, -24.8, -8.0. Mean -30.6 ms, sd 25.3, t about -4.2, negative in
12 of 12 pairs. Document served: mean -30.0 ms, sd 27.8, t about -3.7, negative in 12 of
12. Ready: mean +10.7 ms, sd 14.2, t about 2.6, later in 10 of 12.

Pair 1 is the batch's first launch pair and both its runs are the slowest of their arm in
every anchor (A first frame 650, B 549, against arm p50s of 515.1 and 494.1), so it is a
warm-up. Without it: document served mean -22.8 ms, first frame -24.2 ms, still negative
in 11 of 11 pairs. The pre-launch `entryRan` mark moves -2.4 ms on average under the same
swap, which is the scale of a file-swap artefact; the first-frame delta is an order above it.

**Verdict: the document is served earlier and the first frame comes earlier, by about 21
to 22 ms at p50 (about 23 to 24 ms mean without the warm-up pair). The direction is
consistent, not noise, but the size is modest, nothing like the 110 to 160 ms the yield
lane saw at a synthetic 400 ms mount.** At this mount size the document is still served
after `ready` in every run, 78 to 95 ms after it, so the bridge is not answering the fetch
mid-mount; what the early pump buys is pipeline progress while the mounts run. It costs
about 14 ms on `ready` itself (p50 361.1 to 374.7), because the mount and the pump share
the thread, which is the same contention the yield lane measured as mount 10 to 27 ms.

Against the brief's objective line (184.5 ms p50 overhead on a clean quiet run): this arm
does not measure the bare floor, so no overhead is restated here. The app arm's first
frame p50 falls 21.0 ms, and the bare floor is a separate arm this change cannot touch, so
the overhead falls by the same 21.0 ms if the floor is unchanged, to about 163.5 ms. That
is one step, not the 10 ms objective.

The budget arm was not run: two full 15-launch invocations (one per arm) are needed to
compare it and its 5-sample p50 is noisier than the paired deltas, while the paired app
arm already isolates the change.

## What is not changed

- `ready`: still emitted after every mount. No catch was added anywhere.
- The window: still ordered and shown by `createWindow`, never by the pump.
- `pump.ts`: untouched. The pump is started once, with the same timer chain and cadence.

## The process still ends

The pump's timer is the only handle that keeps the process alive (it is deliberately not
unref'd: a live app stays alive on it), so a pump that is never stopped hangs the process.
Measured 2026-12-09: the same child that exits in 0.26 s after 7 window-less ticks runs until
killed when its stop is removed. The normal quit path stops the pump before `process.exit`
(`quit.ts`), and `run()`'s catch stops it before closing windows. `pump-exit.test.ts` pins it
with a child that starts the real platform and the early pump, ticks with no window, stops,
and calls no `process.exit`.

## Gates

- `bun check`: PASS, no type errors in 1,764 files.
- `bun run check:lines`: PASS, no file exceeds 200 lines.
- Targeted tests, none starting AppKit in the test process: `app-mount` and `app-run` (13
  pass), `pump-cadence`, `pump-pool`, `pump-event-service`, `pump-exit`, `app-loop-platform`
  and `app-loop-space` (19 pass). `pump-exit` starts AppKit in a child process only, never
  activates it, and asserts that child exits by itself.
- Not run, the owner is at the machine: the full suite and every e2e.
