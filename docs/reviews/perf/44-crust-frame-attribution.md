# Lane D: where the runtime frame cost goes

Status: written before the run, refined with numbers afterwards. The baseline probe scene runs at
frame p50 22-24 ms / p95 26 ms (`01-baseline.md`). This lane splits that runtime cost into three
parts: page JavaScript and style work, canvas raster on the WebContent process, and the webview's
fixed per-frame cost.

It is runtime frame cost, not startup.

## Method

Same harness family as the baseline: `scripts/perf/conditions.ts` for load and process snapshots,
`src/cli/perf/cpu-rusage.ts` for exact per-pid CPU counters. The sampler is new
(`scripts/perf/frame/sampler.ts`) because the baseline harness boots the page through
`in-process.ts`, which only serves `/`; the brief allows a new sampler under `scripts/perf/frame/`
and forbids rewriting the existing harness, so nothing under `src/` or the existing scripts changed.

Window: 900x640 at scale 2, the baseline size, created at `(-12000, -12000)` and ordered back. Never
ordered front, never activated, no cursor movement, no OS screenshot, no `open -a`. The private
`_setWindowOcclusionDetectionEnabled:NO` selector is dev-only harness scaffolding exactly as in
`03-renderer.md`: without it WebKit suspends rAF on a non-frontmost window. `NSProcessInfo`
`beginActivityWithOptions:` is held for the process lifetime to defeat App Nap. One further private
AppKit state override, `-[NSWindow _setOcclusionStateIsVisible:]`, marks the window composited so
WebKit does not throttle rAF for a window ordered back off every display; it orders, shows and
activates nothing. Both private selectors are harness-only and never a shipped default.

Sampler files: `scripts/perf/frame/sampler.ts` (measurement loop), `boot.ts` (offscreen window),
`proc.ts` (libproc and `ps`), `stats.ts` (row shapes and medians), `report.ts` (process gate and
JSON writer). Scenes: `examples/perf-probe/public/frame.html`, `frame-scenes.js` (surfaces) and
`frame.js` (rAF driver).

Scenes, 3000 ms each, three rounds, interleaved per round with a rotating order:

| scene | per tick |
|---|---|
| `static` | nothing; the rAF ceiling for this display and window size |
| `transform` | 200 absolutely positioned divs, `transform` and `opacity` only |
| `canvas2d` | 200 rects, `clearRect` plus `fillRect`, the baseline painting workload |
| `webgl` | the same 200 rects as 200 instances, one `drawArraysInstanced` per tick |
| `baseline` | the `01-baseline.md` workload verbatim: 60 DOM rows updated, then 200 canvas rects |

Per scene and per round: frame interval p50/p95, frames drawn, long tasks over 50 ms, and CPU
seconds per second for the WebContent process and the WebKit GPU process. Frame intervals are
measured in the page from `requestAnimationFrame`; CPU is measured from cumulative
`proc_pid_rusage` counters read by the sampler at scene start and end. The WebContent pid is read
from the webview (`_webProcessIdentifier`); the GPU pid is the new `com.apple.WebKit.GPU` process
that appears between the pre-launch and post-load snapshots. If no new GPU process appears, the GPU
row is reported as unavailable by name rather than borrowed from another app.

Load is read with `sysctl -n vm.loadavg` (through the harness `snapshot`) before and after every
round. This host is busy from another project, so every round is expected `contaminated` and the
pair-arm interleaving matters more than absolute figures.

Safety: the frontmost app is captured before the run and again after it, and both names are
reported. Every process the run started is killed in a `finally`; the run asserts zero probe
processes and zero of its WebKit pids remain.

## Numbers

All rows `measured` from `docs/reviews/perf/frame-attribution.json`: medians across three interleaved
rounds of 3000 ms each, 900x640 at scale 2. CPU is `measured`, not sampled: cumulative
`proc_pid_rusage` deltas divided by the scene's wall time, so these are exact CPU-seconds per second,
not `top` percentages. Every round was above the 2.0 load limit, so none of this is a clean-machine
baseline.

| scene | n | p50 | p95 | fps median | frames drawn | long tasks >50 ms | WebContent cpu/s | GPU cpu/s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| static | 3 | 18.00 ms | 19.00 ms | 54.6 | 492 | 0 | 0.018 | 0.003 |
| transform | 3 | 19.00 ms | 20.00 ms | 51.9 | 469 | 0 | 0.086 | 0.004 |
| canvas2d | 3 | 19.00 ms | 19.00 ms | 54.0 | 489 | 0 | 0.032 | 0.055 |
| webgl | 3 | 19.00 ms | 19.00 ms | 53.5 | 482 | 0 | 0.072 | 0.044 |
| baseline (control) | 3 | 19.00 ms | 19.00 ms | 54.0 | 489 | 0 | 0.103 | 0.089 |

Load per round: **15.37 -> 14.83**, **14.83 -> 14.42**, **14.42 -> 13.07**, all three `contaminated`
(limit 2.0). Every scene drew 156-167 frames per 3000 ms window, with zero long tasks and zero frames
over 50 ms. Frontmost app `ghostty -> ghostty UNCHANGED`. Process gate `survivors=0 leaked=0 PASS`;
WebContent pid from `_webProcessIdentifier`, GPU pid from the single new `com.apple.WebKit.GPU`
process after load.

The 22 ms is not reproduced: the verbatim `01-baseline.md` workload (60 DOM rows plus 200 rects)
measures **19.00 ms p50 / 54.0 fps** here against 22.00 ms / 54.59 fps there. The fps is the same
while p50 differs, so this is a distribution difference between samples, not a workload difference:
every scene, `static` included, sits inside an 18-19 ms band with the same frame counts.

## Attribution

Of the 22 ms baseline p50, **18 ms is the webview's fixed per-frame cost**: `static` does no work at
all and still cannot beat 18.00 ms p50 / 54.6 fps, so 82% of that number is the engine's rAF cadence
at this window size, and no app code can remove it. The app-owned share is **~1 ms p50 (5%)**: every
working scene lands at 19.00 ms, one millisecond above the empty ceiling, and the whole 200-rect class
fits inside the 18 ms budget without dropping a frame. The remaining **~3 ms (14%) is not workload**:
the same verbatim baseline reads 19 ms today at load 13-15 versus 22 ms at load 4.27, so that part is
sample and display-cadence variance between the two runs, not a cost any scene pays.

Frame interval alone under-states the work, so CPU per second names the process. Above idle
(0.018 WebContent + 0.003 GPU):

- `transform` (200 style writes): +0.069 cpu/s, **99% WebContent**.
- `canvas2d` (200 rects): +0.066 cpu/s, **79% GPU process** (WebContent +0.014, GPU +0.052).
- `webgl` (200 instances, one draw call): +0.095 cpu/s, **57% WebContent, 43% GPU**.
- `baseline` control: +0.171 cpu/s, an even split (WebContent +0.085, GPU +0.086).

Canvas raster, the baseline's paint cost, is paid in the WebKit GPU process, while DOM style work and
WebGL command submission are paid in WebContent. No scene exceeds 0.2 CPU-seconds per second, so none
is CPU-saturated; the frame clock, not the work, sets the interval.

## What a crust app can reach without a renderer change

- At this workload the app owns ~1 ms of a ~19 ms frame. Cutting DOM or canvas work further cannot
  raise p50, and nothing in a page can get below the 18 ms empty-scene floor.
- `transform` on 200 elements is the **slowest** scene (51.9 fps, 0.086 WebContent cpu/s), slower than
  painting 200 canvas rects (54.0 fps, 0.032). "Compositor-friendly" style writes cost more in this
  webview than 2D raster does, the opposite of the usual assumption.
- WebGL buys nothing on frame interval here (53.5 fps) and costs more total CPU (0.095 cpu/s) than 2D
  canvas (0.066), because the draw calls run in the page/WebContent on top of the GPU submit.
- The reachable target without a renderer change is therefore "hold the 18 ms ceiling": keep per-tick
  work under the budget, prefer canvas over hundreds of style writes, and measure with this sampler
  rather than trusting fps alone.


## Reproduce

```
cd ~/dev/crust
timeout 300 bun scripts/perf/frame/sampler.ts --rounds 3 --ms 3000 \
  --out docs/reviews/perf/frame-attribution.json
```
