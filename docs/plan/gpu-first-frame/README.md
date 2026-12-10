# Plan: is a GPU-native crust faster than the WebView?

Status as of 2026-12-10.

## Decided

- The question is runtime rendering performance, not startup.
- Microbenchmark limits are measured and corrected: `docs/reviews/perf/47-webkit-limit.md`,
  `48-metal-limit.md`, `49-instrument-audit.md`, verdict in `50-gpu-verdict.md`.
- The complex-scene comparison runs **offscreen** now: frame cost, p95/p99, frames over 16.7 ms and
  over 33 ms, capacity fps, and handler-to-frame latency. Both stack lanes and the comparator are
  built from `briefs/scene-spec.md`.
- A **visible** 60 Hz run is deferred: the owner said "on screen but later when I tell u". Do not run
  it until he says so, and it is the only way to observe true fps, real jank from missed vsync, and
  click-to-photon through the OS event path.

## Gate on the visible run

Both implementations must refuse `--visible` unless `CRUST_SCENE_VISIBLE=1` is set, and the run needs a
window ordered behind everything, never activated, closed afterwards, with the frontmost app captured
before and restored after.

## Open question for later

Input latency was measured handler-to-frame-start on both stacks, which is not the OS path. A visible
run with real input is the only way to answer it.