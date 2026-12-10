# Lane J: compare the two scene runs, and prove they are the same image

Two lanes are implementing `scene-spec.md` on WebKit and on Metal. This lane builds the comparison
that turns their JSON into one verdict, including the parity check, and must not judge either stack
on a mismatch.

## Deliverable, write it first

- `docs/reviews/perf/53-scene-compare.md`
- `scripts/perf/scene/compare.ts` and its fixtures

## Requirements

- Read both stacks' result JSON and frame-0 readbacks. Compute SHA-256 of each frame, the mean absolute
  difference between them, and state plainly whether they are the same image at the 2/255 tolerance.
  If the difference exceeds it, the comparison is void and the report says so instead of ranking.
- Produce one table: stack, variant, frame cost p50/p95/p99/max, frames over 16.7 ms, frames over
  33 ms, implied fps ceiling, latency p50/p95, and the load readings.
- Report the realistic-game reading: what each stack would sustain, and how much jank that implies at
  60 Hz and at 30 Hz.
- List every confound that survives: load, half-float fallback, batch differences, and anything else
  the two lanes did differently, with the direction it favours.

## Running it

The two producers may not have finished when this lane does. Build the comparator, prove it against
synthetic fixtures (a matching pair, a pair that differs beyond tolerance, a pair with missing
fields), and stop. Do not poll, do not sleep, do not watch for their files. If both result files exist
when the build is done, run it once and report the table; otherwise report "waiting for both".

## Rules

- Own only `scripts/perf/scene/` and your report path. Never edit the two implementations.
- One tree, no worktree. No commit, no push.
- `rg`, never `grep`; `fd`, never `find`; explicit paths only.
- No `sed`, no `python3`, no `sleep` waits.
- `bun run check:lines` must pass; every file under 200 lines.
- DO NOT WASTE TURNS: batch every independent call.