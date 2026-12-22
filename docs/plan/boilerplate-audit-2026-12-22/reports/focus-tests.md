# Focus tests lane report

## Root cause evidence

`scripts/butter-sweep.test.ts` spawned a real AppKit child via `runSweepProbe` with no focus capture or restore, even though the child exits and macOS can hand the front to the next app in z-order (Ghostty). `scripts/butter-sweep-ax.test.ts` already wrapped its spawn with `runSweepWithFocus`, but the main sweep did not. `scripts/butter-sweep-activation.test.ts` spawned a real child with fake IO and `restore: false`, so no real restore occurred.

## Files changed

- `scripts/butter-sweep.test.ts`: imported `runSweepWithFocus` and `sweepFocusIo`; wrapped `runSweepProbe` with real focus capture/restore, `activated: true` so a fullscreen capture is restored.
- `scripts/butter-sweep-activation.test.ts`: imported `sweepFocusIo`; wrapped the real child spawn with an outer `runSweepWithFocus` using real IO and `activated: true`, while keeping the inner fake-IO `restore: false` proof intact.
- `scripts/butter-sweep-focus.test.ts`: added fake-IO tests pinning capture before run, restore of a non-fullscreen captured app with `activated: false`, and restore of a fullscreen captured app with `activated: true`.

## Checks run

- Targeted unit tests with fake IO only; no real activating GUI child run locally.

## Unverified items

- The coordinator should run the real activating sweep once to confirm the non-activating child now restores the captured app instead of leaving Ghostty in front. The fake-IO tests cannot prove OS-level restore.