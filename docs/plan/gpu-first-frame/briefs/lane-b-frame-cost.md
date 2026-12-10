# Lane B, second half: the same scene on the GPU, at runtime

The owner asked about runtime smoothness, not launch. The first report (`42-metal-first-frame.md`)
measured exec-to-first-frame and found 6.9 ms of GPU pipeline cost per presented frame. This half
measures what a Metal window actually sustains for the scene crust's baseline uses, so the two
stacks can be compared on the same workload.

## Deliverable, write it first

- `docs/reviews/perf/46-metal-frame-cost.md`
- Instrument under `scripts/perf/gpu/metal/frame/` (reuse the window, layer and runner patterns
  from the launch probe; do not modify its files)

## Workload

200 quads, each animated by a per-frame transform (position and rotation), drawn over the same
window geometry as crust's baseline: 1800x1280 points at scale 2, so a 3600x2560 backing surface.
One clear plus one instanced draw call per frame.

## Rows

1. `throughput`: `displaySyncEnabled = false`, three drawables with a semaphore, 2000 frames as fast
   as the pipeline allows. Report per-frame CPU time (encode plus commit) and, from
   `MTLCommandBuffer.gpuStartTime`/`gpuEndTime`, GPU time. Report achieved frames per second.
2. `vsync`: `displaySyncEnabled = true`, 5 seconds, report presented frames, dropped frames, and
   frame-interval p50/p95.
3. `clear-only`: one clear per frame at the same size, the control that isolates draw cost from
   pipeline cost.

## Method

- Time with `clock_gettime_nsec_np(CLOCK_UPTIME_RAW)`; collect GPU times from the command buffer.
- Report p50/p95, launch or frame counts, and the load before and after each round from
  `sysctl -n vm.loadavg`. Label every round, and say which rows are load-sensitive.
- Offscreen only: negative coordinates, `orderBack(nil)`, `setActivationPolicy(.prohibited)`, never
  front, never activate, never `open -a`. If vsync cadence needs a visible window, report the
  refusal and skip that row rather than taking the owner's screen.
- Kill every process by recorded pid in a `finally` and assert zero remain.

## Report contents

- The three rows with numbers, and the implied per-frame budget at 60 and 120 Hz
- What 200 animated quads cost on the GPU on this machine versus the 6.9 ms pipeline floor
- The reproduce command
- One line: what this says a GPU-native crust could sustain, and what it does not say

## Rules

- One tree, no worktree. No commit, no push.
- `rg`, never `grep`; `fd`, never `find`; explicit paths only.
- Never run the full test suite.
- `bun run check:lines` must pass for your files; every file under 200 lines.
- DO NOT WASTE TURNS: batch every independent call.