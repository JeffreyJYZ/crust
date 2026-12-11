# Addendum: the visible run may come to the front

Owner approval, 2026-12-10, chosen from the question tool after the behind-only attempt refused on
occlusion: the probe window may be ordered front, take focus, and hold it for the ten second run.

## What changes

- The window may call `orderFront` and activate, so occlusion is no longer a problem.
- Still 900x600 points, still a ten second cap, still closed in a `finally`, still one stack at a time
  behind `$TMPDIR/crust-visible.lock`.
- Capture the frontmost app before the window exists and restore that same app after it closes. The
  activation is now expected, so the report states "focus taken, restored to X" rather than unchanged.
- Keep the occlusion refusal as a fallback for a run that does not front, but fronting runs skip it.
- Nothing else changes: same scene, same variants, 10 s of paced frames plus 200 latency samples
  inside the 20 s cap, same output fields including `osHop: unmeasured`.

## Order

WebKit first. Metal only after WebKit reports and the lock is free.