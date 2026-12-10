# Lane P: the visible 60 Hz run, one stack at a time

The owner approved a visible window for this measurement via the question tool on 2026-12-10. It is
approved once per stack, sequentially, never concurrently.

## Rules for the window

- 900x600 points, positioned on screen at a normal spot, ordered **back**, never activating, never
  taking key focus, no cursor movement.
- Total visible time under 20 seconds. Close it in a `finally` so a throw, an assertion or a timeout
  still closes it, and restore the frontmost app captured before the run.
- A lock file at `$TMPDIR/crust-visible.lock`, created with `O_EXCL`, so two lanes can never have a
  visible probe at once. Remove it in the same `finally`. If the lock exists, refuse and say so.
- Report frontmost before and after, and confirm it is unchanged.

## What to measure, 10 seconds of paced frames

1. Frame interval p50/p95/p99, presented frame count, dropped frames against 60 Hz, and jank frames
   whose interval exceeds 2x the median.
2. Latency, handler to presented frame, 200 samples: an in-app synthetic pointer event records its
   handler timestamp, and the next present records the other end. Label it handler-to-present; it
   excludes the OS event hop.
3. The same scene and variants at 900x600 points, so the numbers compare with the offscreen sweep.

## What this cannot give, and must say

Click-to-photon through the OS input path needs a real click, because synthesising input on the
owner's machine is banned. Two options, reported separately: either the owner supplies a handful of
real clicks and the app uses the event's own timestamp, or the OS hop is left unmeasured and named as
unmeasured. Do not invent it.

## Report

- The frame-interval table, dropped and jank counts, the latency p50/p95, the load
- Which numbers are presented-frame measurements and which are cost or handler-only
- The reproduce command, including the environment flag the visible mode requires