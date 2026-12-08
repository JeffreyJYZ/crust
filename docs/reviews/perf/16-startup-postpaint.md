# Startup: mounts after the first painted turn

Measured 2026-12-09 in `~/dev/worktrees/crust/startup-postpaint` (branch
`perf/startup-postpaint`), following `15-startup-attribution.md` (deferred mounts are 11.0 ms
of crust-owned work) and `15-startup-pump.md` (the pump with the launch, PR #202).

## Resolved order

The two changes touch the same launch order, so they landed as one:

1. platform start: shim load, `NSApplicationLoad`, `sharedApplication`, activation policy
2. deep-link delegate installed, **pump started** (`beginLaunch`, #202)
3. first window built, `loadRequest` issued, `finishLaunching`, menu install, raise
4. **first painted turn reported** (`pumpForFirstPaint`, this lane)
5. deferred mounts, `ready`, lifecycle watches

The pump no longer starts anywhere else: step 4 only arms the paint report on the already
running pump. A platform that does not implement `afterFirstPaint` mounts at once after the
window, which keeps #202's order for it.

Darwin's paint report is the pump's first tick with a painting window, the first AppKit turn
after the window exists and the earliest turn a frame can be committed on. It is not a pixel
proof: the backend cannot see the page's own `requestAnimationFrame` (`src/perf/sample.ts`),
and the shim's paint flag is app visibility with a 120-tick startup grace (`shim/app.c`).

## Paired measurement

The fixture is `bun scripts/perf/startup-app.ts measure`, the real `startApp` app whose
window is never activated. Load was read before every run and every sample is contaminated,
so the deltas rely on the pairing and the alternating order, not on the load.

First, this lane alone against `origin/main` (10 pairs, alternating, load 3.85 to 4.10 with a
runaway `rg` from another session pinning a core, committed as `startup/postpaint-*`): first
frame median -17.2 ms (9 of 10 pairs negative), `ready` median +24.5 ms (10 of 10 positive).

After merging #202 the effect was no longer reproducible against the newer main, and two
four-arm runs disagreed in sign. The deciding run is three arms in ABBA order (odd rounds
main, pump, combined; even rounds reversed), 12 rounds, load 2.06 to 3.57, every sample
contaminated. Samples are `startup/combo3-*.json`.

| Arm | first frame p50 | ready p50 |
|---|---:|---:|
| main | 399.1 | 263.3 |
| main + #202 (pump with launch) | 398.1 | 266.5 |
| combined | 400.8 | 268.6 |

Paired per-pair deltas, median (mean), negative or positive pairs out of 12:

| Comparison | first frame | ready |
|---|---:|---:|
| #202 vs main | +1.6 (+0.9), 5 negative | +3.2 (+4.0), 8 positive |
| combined vs main | +1.8 (+3.6), 3 negative | +4.3 (+6.0), 9 positive |
| combined vs #202 | +3.8 (+2.7), 5 negative | +4.5 (+2.0), 8 positive |

**Verdict: no first-frame separation is measurable on this machine today, for either change
or the combination.** The spread is the page's own vsync quantisation (about 16 ms), larger
than every delta, and the newer main already issues the navigation before `finishLaunching`
(#197), which shrinks the overlap #202 originally measured on an older base. The pump
running before the window does make the paint wait nearly free: combined against #202 is
+2.7 ms mean on the frame and +2.0 ms on `ready`, inside the noise. What the combination
adds over #202 is the guarantee that no mount runs before the first painted turn, not a
measured frame win, and it costs a few ms on `ready`. If that guarantee is not wanted,
#202 alone is the simpler mechanism, and #202 is contained in this branch either way.

## Failure after the frame

A mount that throws after the frame is drawn rejects the launch with its own reason:
`run()` stops the pump (`stopLaunch`), closes the configured windows and rethrows, and
`ready` is never emitted. The app cannot run half-mounted, and a window left up would show a
page whose backend never finished. Two tests cover the two ends: `pump-exit.test.ts` (a
child process proves a stopped launch pump lets the process exit) and
`app-launch.test.ts` (a throwing mount after the paint report rejects, closes the window
and stops the pump).

## Gates

Owner at the machine, so no e2e and no full suite.

- `bun check`: PASS, no type errors in 1,772 files (whole tree, no file list).
- `bun run check:lines`: PASS, no file exceeds 200 lines.
- Targeted tests: `app-mount`, `app-launch`, `app-run`, `plugins-mount`,
  `pump-first-paint`, `pump-cadence`, `pump-pool`, `pump-event-service`, `pump-exit`,
  darwin `platform`, `app-loop-platform`: 51 pass, 0 fail.
