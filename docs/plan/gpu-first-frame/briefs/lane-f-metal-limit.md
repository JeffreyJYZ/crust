# Lane F: Metal's limit on the same three axes

Companion to `47-webkit-limit.md`. Same workloads, same geometry, same shader, same forcing, run on
direct Metal. The point is the limit of each stack, not a trivial scene at panel rate.

## Deliverable, write it first

- `docs/reviews/perf/48-metal-limit.md`
- Instrument under `scripts/perf/gpu/metal/limit/` (own files; leave the launch and frame probes alone)

## Workloads, matching the WebKit lane

Window surface: 1800x1280 points at scale 2, so 3600x2560 pixels.

Read `examples/perf-probe/public/limit/spec.json` when it exists and match it exactly, including the
shader semantics. If it does not exist yet, implement these and say so in the report:

Axis A, geometry: N animated instanced quads, N in 200, 1k, 5k, 20k, 100k, 250k, 500k.
Axis B, fill: one full-surface quad, K dependent arithmetic iterations per pixel, K in 1, 16, 64, 256,
1024.
Axis C, draw calls: D separate draw calls of one quad each, D in 1, 10, 100, 1000, 10000.

Ramp each axis until it either crosses 16.7 ms or the process refuses, and say which happened and at
what point. Do not stop at the first crossing: report the next point too, so the curve has a slope.

## Method

- Per frame: encode, commit, `waitUntilCompleted`, then time. Forced completion is what makes this
  the stack's cost instead of the present cadence's, because the offscreen layer is paced at about
  122 Hz regardless of `displaySyncEnabled`.
- Report per config: wall cost p50/p95, `MTLCommandBuffer.gpuStartTime`/`gpuEndTime` GPU time, implied
  max fps, and the crossing point under 16.7 ms.
- Report encode (CPU) cost separately from GPU wait, because CPU encode cost per draw call is exactly
  the number that separates direct Metal from a WebGL-to-ANGLE-to-Metal stack.
- Three rounds, configs interleaved, load before and after each round from `sysctl -n vm.loadavg`,
  every contaminated round labelled.
- Same offscreen discipline: negative coordinates, `orderBack`, `setActivationPolicy(.prohibited)`,
  never front, never activate, never `open -a`. Kill every process by recorded pid in a `finally` and
  assert zero remain.

## Report contents

- The three curves, with the crossing points spelled out
- CPU encode cost per draw call, and how it scales with D on both sides of the comparison if the
  WebKit report is available
- The absolute ceiling for each axis, and the first failure
- One line: where direct Metal hits its wall, and whether the wall is CPU, GPU, memory or bandwidth

## Rules

- One tree, no worktree. No commit, no push.
- `rg`, never `grep`; `fd`, never `find`; explicit paths only.
- Never run the full test suite, and run no other GUI app while measuring.
- `bun run check:lines` must pass; every file under 200 lines.
- DO NOT WASTE TURNS: batch every independent call.