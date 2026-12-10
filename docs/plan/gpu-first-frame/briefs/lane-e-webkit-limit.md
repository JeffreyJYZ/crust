# Lane E: where WebKit's frame budget actually breaks

The owner's point: measuring a trivial scene at panel rate says nothing. The question is the load at
which each rendering path in a crust webview falls below 60 Hz, and which side saturates.

## Deliverable, write it first

- `docs/reviews/perf/47-webkit-limit.md`
- `examples/perf-probe/public/limit/` and `scripts/perf/limit/`
- `examples/perf-probe/public/limit/spec.json`, the shared specification the Metal lane will match

## Why forced completion

Do not measure with `requestAnimationFrame` pacing: an offscreen webview and the display link cap the
interval at about 16.7 to 18 ms whatever the scene costs, which hides the difference. Instead, issue
one frame's work, force it to complete, and time the completion. That yields the stack's cost per
frame, and `1000 / cost` is its ceiling. Compare that ceiling against 16.7 ms.

## Workload, identical to what the Metal lane will run

Window geometry as the baseline: 1800x1280 points at scale 2, so a 3600x2560 backing surface.

Axis A, geometry: N animated quads (position and rotation changing per frame), one instanced draw
call. N in 200, 1000, 5000, 20000, 100000.

Axis B, fill rate: one quad covering the whole surface, fragment shader running K dependent iterations
of arithmetic per pixel. K in 1, 16, 64, 256.

Stacks:

- `webgl2` for both axes
- `canvas2d` for axis A only, N filled rects per frame, no shader

## Method

- WebGL: after the draw, force completion with `gl.finish()` (or a 1x1 `readPixels`) and time the
  whole frame with `performance.now()`.
- canvas2d: draw, then `ctx.getImageData(0, 0, 1, 1)` to force raster completion, and time it.
- Report per (stack, N) and (stack, K): cost per frame p50/p95 over the samples, implied max fps, and
  the crossing point where cost exceeds 16.7 ms.
- Separate the encode time from the completion wait, so the report can say whether JS, IPC or the GPU
  is the wall.
- Sample the WebContent and GPU process CPU per second for each config so the saturated side is named.
- Three rounds, 1.5 s per config, configs interleaved. Load before and after each round from
  `sysctl -n vm.loadavg`; label every contaminated round and still report it.
- Write `spec.json` with the exact Ns, Ks, geometry, quad animation, shader source, and pixel format,
  so the Metal lane can reproduce byte-identical work.

## No activation

Offscreen window at negative coordinates, `orderBack`, never front, never `activate`, never `open -a`,
no cursor movement. Capture the frontmost app before and after and report both names. Kill every
process by recorded pid in a `finally`, assert zero remain.

## Rules

- One tree, no worktree. No commit, no push.
- `rg`, never `grep`; `fd`, never `find`; explicit paths only.
- Never run the full test suite, and do not run any other GUI app while measuring.
- `bun run check:lines` must pass for your files; every file under 200 lines.
- DO NOT WASTE TURNS: batch every independent call.