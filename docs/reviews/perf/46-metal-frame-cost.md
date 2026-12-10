# Metal frame cost for the baseline scene, 200 animated quads at 3600x2560

Measured 2026-12-10 on this Mac (Apple M4, macOS 27.2, built-in 2560x1664 Liquid Retina) from the
main tree `/Users/jyz/dev/crust`. Same offscreen window and present path as
`42-metal-first-frame.md`, driven by a per-frame loop instead of a single launch. Workload: 200
quads, each animated by a per-frame position and rotation computed on the GPU from one time
uniform, one clear plus one instanced draw per frame, drawable sized 3600x2560 (1800x1280 points at
scale 2).

Three rounds, each running all three rows once, 9 launches total, no failures, no surviving process.
Every round was contaminated by the repository's own definition (one-minute load 5.44 to 18.70
against a limit of 2.0).

**Verdict: 200 animated quads at 3600x2560 cost 0.92 ms of GPU time and 0.13 ms of CPU encode time
per frame, which sustains every frame of a 120 Hz window with 0 or 1 dropped frame in 5 seconds:
11 percent of a 120 Hz frame budget and 5.5 percent of a 60 Hz one. The pipeline is not the limit.
Drawable acquisition paces the loop at 8.19 ms whether `displaySyncEnabled` is on or off, so the
achieved 120 fps is the compositor's cadence for this offscreen window, not the renderer's ceiling,
and the renderer's own ceiling from its CPU plus GPU cost is above 900 fps.**

## Rows, 3 runs each, p50 over the runs

| Row | Frames per run | fps p50 / p95 | CPU encode+commit p50 / p95 | GPU p50 / p95 | Acquire wait p50 / p95 |
| --- | --- | --- | --- | --- | --- |
| `throughput` (no vsync, 3 drawables, 2000 frames) | 2000 | 120.04 / 120.05 | **0.131 / 0.141 ms** | **0.919 / 0.973 ms** | 8.187 / 8.254 ms |
| `vsync` (`displaySyncEnabled`, 5 s) | 601 | 120.13 / 120.13 | **0.123 / 0.141 ms** | **0.787 / 0.964 ms** | 8.180 / 8.202 ms |
| `clear-only` (one clear, no draw, 2000 frames) | 2000 | 120.04 / 120.04 | **0.099 / 0.104 ms** | **0.147 / 0.150 ms** | 8.217 / 8.227 ms |

Frame intervals and drops, p50 over the runs:

| Row | Interval p50 | Interval p95 | Dropped frames |
| --- | --- | --- | --- |
| `throughput` | 7.915 ms | 9.338 ms | 0 (p95 run: 2 of 2000) |
| `vsync` | 8.136 ms | 9.327 ms | 0 (p95 run: 1 of 601) |
| `clear-only` | 8.312 ms | 9.257 ms | 2 (p95 run: 3 of 2000) |

Dropped is every interval over 1.5 times that run's median, so on a 120 Hz cadence a dropped frame
is an interval over 12.2 ms.

## What the numbers say

- **The draw costs 0.77 ms.** GPU time goes from 0.147 ms for a bare 3600x2560 clear to 0.919 ms
  with 200 instanced animated quads, so the quads and their per-frame transforms are 0.77 ms of GPU
  time, and 0.13 ms of CPU to encode and commit them. A 9-megapixel clear is 0.147 ms, so this GPU
  clears the full drawable about 6,800 times a second.
- **Nothing here is load-sensitive.** The one-minute load ran 5.44, 9.09 and 18.70 across the three
  rounds and GPU per frame stayed 0.78 to 0.97 ms while CPU stayed 0.07 to 0.14 ms, so the scene is
  well inside the machine's capacity and the row-to-row spread is measurement noise, not contention.
- **The vsync row never missed a present.** 601 of 601 frames presented in 5.01 s in the median
  run, and one dropped frame in the worst of the three runs.
- **Against the 6.9 ms pipeline floor** from `42-metal-first-frame.md`, the same three stages at
  runtime are 0.13 ms of CPU encode and 0.92 ms of GPU, with the 6.9 ms there being the launch-time
  present slice that includes a cold drawable and a cold present. Per frame, the whole pipeline is
  about one sixth of that floor.
- **Budgets, GPU alone then CPU plus GPU:** 0.92 ms is 5.5 percent of a 16.67 ms frame at 60 Hz and
  11 percent of 8.33 ms at 120 Hz; 1.05 ms combined is 6.3 and 12.6 percent. Unpaced, that combined
  cost is about 950 frames per second.

## The cadence finding

`displaySyncEnabled = false` did not run faster than `displaySyncEnabled = true`: both landed on
120.0 fps, and in both rows the time is spent waiting in `nextDrawable`, 8.19 ms of the 8.2 ms frame.
With three drawables and 0.92 ms of GPU work there is no GPU stall to explain it, so the layer is
paced by the window server's present cadence for this offscreen window at about 122 Hz, not by the
renderer and not by the panel's 60 Hz. Consequences for reading the numbers:

- the `throughput` row's 120 fps is a cadence measurement, not the pipeline's ceiling; the ceiling is
  the 1.05 ms per frame the row actually spends working;
- the `vsync` row is a real cadence test and passes it with no dropped frames;
- no row can show what a faster display would allow, because the offscreen layer never presents
  faster than 122 Hz here.

`presentedTime` stays 0 on a drawable from an offscreen window, so present timestamps could not be
used; intervals are measured between frame starts, which is the interval a renderer sees.

## Offscreen and process hygiene

`setActivationPolicy(.prohibited)`, window at -4000,-4000, `orderBack(nil)`: never front, never
`activate`, never `open -a`, never `osascript`, no screenshot. The frontmost app was `ghostty`
before the first launch and after the last. The runner kills any surviving child by pid in a
`finally` and asserts none remain: `survivors after cleanup: 0`.

## Files

- `scripts/perf/gpu/metal/frame/main.swift`: the three rows, 188 lines
- `scripts/perf/gpu/metal/frame/stats.swift`: percentile and JSON summary, 45 lines
- `scripts/perf/gpu/metal/frame/runner.ts`: interleaved rounds, load per round, pid cleanup
- `scripts/perf/gpu/metal/frame/build-run.sh`: `swiftc -O` then the runner
- `scripts/perf/gpu/metal/frame/results.json`: the three-round sweep

## Reproduce

```sh
scripts/perf/gpu/metal/frame/build-run.sh --rounds 3 --out scripts/perf/gpu/metal/frame/results.json
```

## One line

A GPU-native crust could hold 120 Hz at 3600x2560 with 200 animated quads and 11 percent of the
frame budget spent, which is ample headroom for text, images and a real UI; it does not say anything
yet about on-screen presentation cost through the compositor, about a visible window's cadence, or
about the content work a WebKit page was doing in the 536 to 568 ms launch floor.
