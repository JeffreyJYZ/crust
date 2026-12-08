# Startup: the paint wait did not reproduce

Measured 2026-12-09 in `~/dev/worktrees/crust/startup-postpaint` (branch
`perf/startup-postpaint`), following `15-startup-attribution.md` (deferred mounts are 11.0 ms
of crust-owned work) and `15-startup-pump.md` (the pump with the launch). This is the record
of a negative result; no code from that branch is kept.

## What is on main

PR #202 is merged (`ad593082`): the pump starts with the launch, before the first window
exists, and `ready` still comes after every mount.

The branch measured here added a second step: the deferred mounts waited for the pump's
first painting tick, armed through two new optional `Platform` members (`afterFirstPaint`,
`stopPump`). Darwin's paint report was the first tick with a painting window, the first
AppKit turn after the window exists. It is not a pixel proof: the backend cannot see the
page's own `requestAnimationFrame` (`src/perf/sample.ts`), and the shim's paint flag is app
visibility with a 120-tick startup grace (`shim/app.c`).

## Paired measurement

The fixture is `bun scripts/perf/startup-app.ts measure`, the real `startApp` app whose
window is never activated. Load was read before every run and every sample is contaminated,
so the deltas rely on the pairing and the alternating order, not on the load.

First run, the paint wait alone against `origin/main`, 10 pairs alternating (load 3.85 to
4.10, a runaway `rg` from another session pinning a core, samples `startup/postpaint-*`):
first frame median -17.2 ms (9 of 10 pairs negative), `ready` median +24.5 ms (10 of 10
positive).

After merging #202 the effect did not reproduce, and two four-arm runs disagreed in sign.
The deciding run is three arms in ABBA order (odd rounds main, pump, combined; even rounds
reversed), 12 rounds, load 2.06 to 3.57, every sample contaminated. Samples are
`startup/combo3-*.json`.

| Arm | first frame p50 | ready p50 |
|---|---:|---:|
| main | 399.1 | 263.3 |
| main + #202 | 398.1 | 266.5 |
| combined (pump with launch, then paint wait) | 400.8 | 268.6 |

Paired per-pair deltas, median (mean), negative or positive pairs out of 12:

| Comparison | first frame | ready |
|---|---:|---:|
| #202 vs main | +1.6 (+0.9), 5 negative | +3.2 (+4.0), 8 positive |
| combined vs main | +1.8 (+3.6), 3 negative | +4.3 (+6.0), 9 positive |
| combined vs #202 | +3.8 (+2.7), 5 negative | +4.5 (+2.0), 8 positive |

**The ABBA run is the deciding one.** The page's first frame is quantised to its vsync, so
the spread is about 16 ms, and every delta here is 2 to 4 ms. A 16 ms quantisation swamps a
2 ms delta at this load, which is why the earlier -17.2 ms could not be told apart from
zero, and why the later +1.8 ms cannot either. The one consistent part is that the paint
wait does not help: combined against #202 is +2.7 ms mean on the frame and +2.0 ms on ready.

## Why it did not reproduce

The first run measured against a main without #202 but also, more importantly, with #197
already in place. #197 issues the window's navigation before `finishLaunching` and the menu
install, so the document request is no longer queued behind the launch tail. The overlap
#202 originally exploited on an older base had shrunk, and with the pump already running
before the window there was nothing left for a paint wait to protect.

## Verdict

The paint wait is not kept. It is an unmeasured guarantee: it adds two optional `Platform`
members, makes `ready` a few milliseconds later, and no paired run shows an evidenced
benefit. The code stays on `perf/startup-postpaint` and #209 closes; #202 is contained there
and already on main.

## Failure behaviour, measured on the code branch

A mount that throws after the frame is drawn rejected the launch with its own reason:
`run()` stopped the pump, closed the configured windows and rethrew, and `ready` was never
emitted. `pump-exit.test.ts` (a child process proves a stopped launch pump lets the process
exit) and `app-launch.test.ts` (a throwing mount after the paint report) covered the two
ends.

## Gates, on the code branch

- `bun check`: PASS, no type errors in 1,772 files (whole tree, no file list).
- `bun run check:lines`: PASS, no file exceeds 200 lines.
- Targeted tests (`app-mount`, `app-launch`, `app-run`, `plugins-mount`,
  `pump-first-paint`, `pump-cadence`, `pump-pool`, `pump-event-service`, `pump-exit`,
  darwin `platform`, `app-loop-platform`): 51 pass, 0 fail.

This record is docs only, so those gates belong to the branch they ran on, not to this one.
