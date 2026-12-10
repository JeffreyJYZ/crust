# Lane E: where WebKit's frame budget actually breaks

Status: method written before the run, numbers filled afterwards. This measures capacity, not
startup. It does not use rAF pacing: an offscreen webview caps the interval near 16.7 to 18 ms
whatever the scene costs, so pacing hides the difference. Each frame's work is issued and forced to
complete, and the completion is timed. There is no rAF and no timer inside the loop, so display
cadence cannot cap or inflate a sample, and `1000 / cost` is the stack's ceiling.

## Workload

Window 1800x1280 points at scale 2, so a 3600x2560 backing surface. `spec.json` beside the page is
the authoritative copy, so the Metal lane runs the same values, geometry and shader source.

| axis | stack | unit | values | crossing at 16.7 ms |
|---|---|---|---|---|
| geometry | `webgl2` | N animated quads, one instanced draw call | 200, 1000, 5000, 20000, 100000, ramped to 400000 | **none measured** |
| fill | `webgl2` | one full-surface quad, K dependent arithmetic iterations per pixel | 1, 16, 64, 256, ramped to 1024 | **K = 516** |
| draw calls | `webgl2` | D draws of one quad each, no instancing | 1, 10, 100, 1000, 10000, ramped to 40000 | **D = 28217** |
| canvas2d | `canvas2d` | N filled rects, no shader | 200, 1000, 5000, 20000, 100000 | **N = 29818** |

The draw-call axis exists because per-call IPC (page WebGL to ANGLE to Metal) is the suspected wall
and the geometry axis cannot expose it: instancing keeps the whole scene to one call.

## Method

- WebGL: submit clear plus draw, then `gl.finish()`, then a 1x1 `gl.readPixels`. Encode, finish and
  readback are timed separately, so the wall is named rather than assumed.
- canvas2d: draw, then `ctx.getImageData(0, 0, 1, 1)` and time it.
- Per (axis, value): cost p50/p95, implied max fps, frame count, and the crossing where cost exceeds
  16.7 ms. The crossing is interpolated in `log(value)` between the last point under the budget and
  the first over it.
- CPU per second for the WebContent and WebKit GPU processes from cumulative `proc_pid_rusage`, read
  before and after each config's wall window.
- Three rounds, 1.5 s per config, interleaved with a rotating order. Load read before and after each
  round; every round over 2.0 is labelled contaminated and still reported.
- `performance.now()` is coarsened to 1 ms in WebKit, so 1.00 ms is the measurement floor. Every
  crossing above is far beyond it.

## Control rows

An earlier version of this harness yielded through `requestAnimationFrame` between batches and read
4 to 16 ms on configs that should have been at the 1 ms floor (fill K=1 at 16 ms, 1000 quads at
8 ms against 200 at 4 ms). That was the timer path, not the axis: a 1x1 readback issued inside a rAF
callback collides with the compositor's present, so the sample included a display frame. The loop is
now synchronous and never yields, and this control matrix, one pass at load 4.60 to 4.26, proves the
axis each row names is the axis being measured:

| row | p50 | p95 | row | p50 | p95 |
|---|---:|---:|---|---:|---:|
| null (clear only) | 1 | 2 | geometry 1000 | 1 | 1 |
| fill K=1 | 1 | 2 | geometry 10000 | 1 | 1 |
| fill K=2 | 1 | 2 | geometry 100000 | 2 | 2 |
| fill K=4 | 1 | 2 | geometry 400000 | 6 | 7 |
| fill K=8 | 1 | 2 | calls D=1 | 1 | 1 |
| fill K=16 | 2 | 2 | calls D=1000 | 2 | 4 |
| fill K=64 | 2 | 4 | calls D=10000 | 7 | 8 |
| fill K=256 | 8 | 8 | calls D=40000 | 19 | 23 |
| canvas2d 1000 | 2 | 4 | canvas2d 10000 | 5 | 7 |
| canvas2d 100000 | 31 | 33 | | | |

`fill K=1` lands on the clear-only floor and rises with K; geometry rises with N, calls with D and canvas2d with N. That is the shape the report depends on, and it is measured, not assumed.

## Numbers

Medians across the three rounds, from `docs/reviews/perf/webkit-limit.json`. `frames` is the total
samples behind the row; `web` and `gpu` are CPU-seconds per second for the WebContent and WebKit GPU
processes. Load ran 4.33 to 4.44, 4.44 to 4.81 and 4.81 to 5.79, so all three rounds are above the
2.0 limit and labelled contaminated. Ramp rows were added after a round, so 200000 quads and
fill-512 and calls-20000 carry two samples, and 400000 quads, fill-1024 and calls-40000 carry one.

| axis | value | cost p50 | cost p95 | max fps | frames | web cpu/s | gpu cpu/s |
|---|---:|---:|---:|---:|---:|---:|---:|
| null | 0 | 1.00 | 2.00 | 1000 | 4332 | 0.01 | 0.10 |
| geometry | 200 | 1.00 | 2.00 | 1000 | 3840 | 0.01 | 0.07 |
| geometry | 1000 | 1.00 | 2.00 | 1000 | 4289 | 0.01 | 0.06 |
| geometry | 5000 | 1.00 | 2.00 | 1000 | 3926 | 0.01 | 0.06 |
| geometry | 20000 | 1.00 | 2.00 | 1000 | 3058 | 0.01 | 0.05 |
| geometry | 100000 | 2.00 | 2.00 | 500 | 2807 | 0.01 | 0.05 |
| geometry | 200000 | 2.00 | 3.00 | 500 | 1293 | 0.01 | 0.06 |
| geometry | 400000 | 5.00 | 6.00 | 200 | 306 | 0.01 | 0.08 |
| fill | 1 | 1.00 | 2.00 | 1000 | 5490 | 0.02 | 0.12 |
| fill | 16 | 1.00 | 2.00 | 1000 | 2911 | 0.01 | 0.06 |
| fill | 64 | 3.00 | 4.00 | 333 | 1448 | 0.01 | 0.07 |
| fill | 256 | 10.00 | 12.00 | 100 | 447 | 0.01 | 0.04 |
| fill | 512 | 16.50 | 17.00 | 61 | 183 | 0.00 | 0.02 |
| fill | 1024 | 34.00 | 35.00 | 29 | 45 | 0.00 | 0.02 |
| calls | 1 | 1.00 | 1.00 | 1000 | 5957 | 0.03 | 0.23 |
| calls | 10 | 1.00 | 2.00 | 1000 | 3813 | 0.02 | 0.10 |
| calls | 100 | 1.00 | 1.00 | 1000 | 4081 | 0.02 | 0.09 |
| calls | 1000 | 1.00 | 2.00 | 1000 | 3414 | 0.10 | 0.21 |
| calls | 10000 | 5.00 | 6.00 | 200 | 990 | 0.30 | 0.55 |
| calls | 20000 | 9.50 | 11.00 | 105 | 309 | 0.41 | 0.75 |
| calls | 40000 | 24.00 | 28.00 | 42 | 62 | 0.48 | 0.85 |
| canvas2d | 200 | 2.00 | 2.00 | 500 | 2352 | 0.02 | 0.08 |
| canvas2d | 1000 | 2.00 | 3.00 | 500 | 2058 | 0.08 | 0.20 |
| canvas2d | 5000 | 3.00 | 4.00 | 333 | 1269 | 0.28 | 0.66 |
| canvas2d | 20000 | 10.00 | 11.00 | 100 | 449 | 0.46 | 1.09 |
| canvas2d | 100000 | 37.00 | 41.00 | 27 | 125 | 0.71 | 1.65 |

## What the curves say

- **Instanced geometry never crosses.** 100,000 quads are 2 ms, 200,000 are 2 ms and 400,000 are
  5 ms, one draw call each, against a 1 ms empty-frame floor. At 60 Hz the geometry axis has more
  than 3x headroom at 400,000 quads, so the vertex/instance path is not a wall at any scene size a UI
  would plausibly draw.
- **Fill crosses at K = 516.** One full-surface quad is 1 ms at K=1, 1 ms at 16, 3 ms at 64, 10 ms at
  256, 16.5 ms at 512 and 34 ms at 1024, so the budget lands just over 500 dependent iterations per
  pixel at 9.2 million pixels. Above the clear floor the cost is linear at about 0.031 ms per
  iteration (25 to 34 microseconds of GPU time per iteration over the whole surface).
- **Draw calls cross at D = 28217.** 1 to 1,000 calls sit at 1 ms, 10,000 are 5 ms, 20,000 are 9.5 ms
  and 40,000 are 24 ms. Above 10,000 the slope is about 0.63 microseconds per call, and the page-side
  encode rises with it (1 ms to 8 ms), so the cost is per-call submission and command processing, not
  pixels: 40,000 one-quad calls cover 15.4 megapixels and cost 24 ms, while the same 40,000 quads in
  one instanced draw are at or below the 100,000-quad row's 2 ms.
- **canvas2d crosses at N = 29818.** 200 and 1,000 rects are 2 ms, 5,000 are 3 ms, 20,000 are 10 ms
  and 100,000 are 37 ms, about 0.34 microseconds per rect. The 100,000 row spends 22 ms issuing the
  `fillRect` calls and 15 ms in `getImageData`, so the page-side 2D command stream is the wall, not
  the rasteriser.
- **The ceilings, in order:** instanced geometry (never, above 400,000) > fill K=516 > draw calls
  D=28,217 > canvas2d N=29,818. The two per-unit paths land within 6 percent of each other at about
  29,000 units, and both are more than 140x the 200-unit scene crust's baseline draws.

## Attribution

- **Geometry and fill are GPU-side.** The page thread is blocked in the readback (WebContent CPU
  0.01 CPU-seconds per second on every geometry row) and the GPU process is the busier side at the
  small end (0.07 against 0.01). For fill the GPU-process CPU *falls* as K rises, from 0.12 at K=1 to
  0.02 at K=1024, while cost rises 1 ms to 34 ms, so the GPU process is waiting on the Metal command
  buffer rather than encoding: the wall is GPU execution or the drawable resolve.
- **Draw calls are split, and the split is the IPC.** WebContent CPU rises from 0.03 to 0.48 and the
  GPU process from 0.23 to 0.85 across the axis, with encode going from 0 to 8 ms and readback from
  1 to 15 ms. One draw call is cheap on both sides; 28,000 of them are not.
- **canvas2d is page-side.** At 100,000 rects WebContent is 0.71 CPU/s and the GPU process 1.65, but
  encode is 22 ms of the 37 ms frame, so the page thread's command submission dominates even though
  raster is paid in the GPU process.
- **No row is CPU-saturated.** The highest total is 2.36 CPU-seconds per second across both processes;
  every wall is a serialised dependency (GPU completion, per-call round trip, or a single-threaded JS
  loop), not a core count.

## Caveats

- **1 ms clock.** WebKit coarsens `performance.now()` to 1 ms, so every sub-millisecond cost reads as
  1.00 ms. The crossings are 16 to 37 ms and far clear of it, and the control matrix above shows the
  floor at K=1 and D=1 rather than a hidden axis cost.
- **Load was 4.33 to 5.79, above the 2.0 limit for every round.** Nothing else ran on the GPU, the
  three rounds agree within 1 to 2 ms per point, and the control pass at 4.60 reproduced the low end,
  but these are not clean-machine numbers.
- **Ramp points are thin.** 200000 quads, fill-512 and calls-20000 have two rounds; 400000 quads,
  fill-1024 and calls-40000 have one. The fill crossing sits between 256 (three rounds) and 512 (two),
  the calls crossing between 20000 (two) and 40000 (one), and the canvas2d crossing between two
  three-round points.
- **The owner opened Pages during round 3**, which is the frontmost change below. Nothing the probe
  did takes focus, and the offscreen window never ordered front.

## Offscreen and process hygiene

Window at (-12000, -12000), `orderBack`, never front, never `activate`, never `open -a`, no cursor
movement, no OS screenshot. The two private selectors (`_setWindowOcclusionDetectionEnabled:NO` and
`_setOcclusionStateIsVisible:YES`) are the same dev-only harness scaffolding Lane D used; without
them WebKit suspends frames on a non-frontmost window. `NSProcessInfo` activity is held for the
process lifetime so App Nap cannot park the run.

`frontmost ghostty -> Pages`: the change is the human opening a browser in round 3, not the probe.
Process gate `survivors=0 leaked=0 PASS` over the WebContent pid, the WebKit GPU pid and every child.
`dpr` 2, viewport 1800x1280, WebGL drawing buffer 3600x2560, canvas2d backing 3600x2560.

## Files

- `examples/perf-probe/public/limit/spec.json`: the authoritative workload, with both vertex and
  fragment shader source for geometry, fill and draw calls, so the Metal lane reproduces it exactly
- `examples/perf-probe/public/limit/frame.html`: the two canvases
- `examples/perf-probe/public/limit/limit-gl.js`: WebGL2 programs and the three draw paths
- `examples/perf-probe/public/limit/limit-2d.js`: the canvas2d path
- `examples/perf-probe/public/limit/limit-driver.js`: `run()`, the synchronous forced-completion loop
  and the row summary
- `scripts/perf/limit/boot.ts`: the offscreen 1800x1280 window, 2x backing
- `scripts/perf/limit/run.ts`: rounds, interleaving, CPU sampling, load, ramp, hard deadline
- `scripts/perf/limit/controls.ts`: the control matrix above
- `scripts/perf/limit/configs.ts`: config list and ramp, derived from `spec.json`
- `scripts/perf/limit/stats.ts`: row shapes, medians, crossings
- `scripts/perf/limit/report.ts`: process gate, summary table, JSON writer
- `docs/reviews/perf/webkit-limit.json`: the three-round sweep

## Reproduce

```sh
cd ~/dev/crust
CRUST_TEST=1 bun scripts/perf/limit/controls.ts --ms 600
CRUST_TEST=1 bun scripts/perf/limit/run.ts --rounds 3 --ms 1500 \
  --out docs/reviews/perf/webkit-limit.json
```

## One line

A stock WebKit webview on this Mac holds 60 Hz up to about 29,000 one-quad draw calls or 29,000
canvas2d rects per frame, about 500 dependent fragment iterations per pixel at 3600x2560, and never
on instanced geometry even at 400,000 quads, so per-call submission and per-pixel fill are the walls
while the instanced path the Metal lane measured is nowhere near its ceiling.


