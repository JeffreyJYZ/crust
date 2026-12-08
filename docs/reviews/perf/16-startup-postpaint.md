# Startup: mounts after the first pump turn

Measured 2026-12-09 in `~/dev/worktrees/crust/startup-postpaint` (branch
`perf/startup-postpaint`, from `origin/main` `152a8f2d`) against a control worktree at the
same commit, `~/dev/worktrees/crust/startup-postpaint-base`. Follows
`15-startup-attribution.md`, where the deferred mounts are 11.0 ms of crust-owned work.

## The change

`App.run()` used to finish every deferred mount and emit `ready` before it started the
pump. It now asks the platform for the first painted frame first (`Platform.afterFirstPaint`,
optional), starts the pump, and mounts once that frame is reported. `ready` stays after
every mount, and the bridge's `handlerWaitMs` still answers an invoke that arrives before
its plugin registers.

Darwin's report is the pump's first tick with a painting window (`pump.ts`). That is the
first AppKit turn after the window exists, and the earliest turn a frame can be committed
on. It is not a pixel proof: the backend cannot see the page's own `requestAnimationFrame`
(`src/perf/sample.ts`), and the shim's paint flag is app visibility with a 120-tick startup
grace (`shim/app.c`). The hook is therefore "one pump turn ran", not "the page painted".

A platform that does not implement `afterFirstPaint` keeps the old order exactly: mounts,
`ready`, then the pump. The pump is only started early when there is at least one mount.

## Failure after the frame

A mount that throws after the frame is drawn still rejects the launch with its own reason:
`run()` stops the pump, closes the configured windows and rethrows, and `ready` is never
emitted. That is the old behaviour plus the pump stop (a live timer would otherwise outlive
the closed windows), and the honest choice: the app cannot run half-mounted, and leaving a
window up would show a page whose backend never finished. `app-mount.test.ts` pins the
rejection reason, the window close, the pump stop and the absent `ready`.

## Paired measurement

`bun scripts/perf/startup-app.ts measure` in each worktree, ten pairs, arm order
alternating per pair, load read before every run. Every sample is contaminated: a runaway
`rg` from another session held one core at about 100% for the whole sweep. Loads were 3.85
to 4.10 (1-minute average) and the fixture recorded `contaminated: true` on all 20 samples,
committed as `startup/postpaint-{base,with}-<n>.json`. The pairing and the alternating
order are what the deltas rely on, not the load.

| Arm | first frame p50 | ready p50 |
|---|---:|---:|
| base (`origin/main`) | 433.99 | 258.99 |
| with (mounts after the first turn) | 416.81 | 283.81 |

Paired per-pair deltas, with minus base, in ms:

- first frame: -61.1, -12.9, -38.5, -17.2, +14.1, -19.7, -10.7, -30.6, -13.8, -20.1
  (median -17.2, 9 of 10 negative)
- ready: +4.9, +26.1, +24.5, +24.8, +42.1, +35.3, +7.3, +23.4, +20.2, +19.9
  (median +24.5, 10 of 10 positive)

**Verdict: the trade is real and it is the expected one.** The first frame moves about
17 ms earlier because the pump runs one full AppKit turn before the mounts instead of after
them, and `ready` moves about 24 ms later because it now waits for that turn (the measured
first tick is 23.3 ms in `15-startup-attribution.md`). The frame win and the ready loss are
the same turn seen from both ends. At a mount size this small the frame win is the only
part that counts against the startup budget, and `ready` was never the budget's endpoint.

## Gates

Owner at the machine, so no e2e and no full suite.

- `bun check`: PASS, no type errors in 457 files (the changed set resolves the whole import
  graph).
- `bun run check:lines`: PASS, no file exceeds 200 lines.
- Targeted tests: `app-mount`, `app-run`, `plugins-mount`, `app-windows`, `pump-first-paint`,
  `pump-cadence`, `pump-pool`, `pump-event-service`: 40 pass, 0 fail.
