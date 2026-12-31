# Focus restore miss: root cause and fix

## Root cause

`restoreFocusVerified` (src/cli/test/focus.ts) called `open -a <captured>` exactly once before polling. `open -a` returns before activation settles, and under load a single activation call can fail to land, so the loop kept reading the app macOS promoted into the foreground after the probe died (WeChat) instead of the captured app. Defaults were also short: 6 attempts / 1.5 s, while the sweep already used 12 / 3 s.

## Fix

- VERIFY_ATTEMPTS 6 -> 12 (3 s under load).
- In `restoreFocusVerified`, re-run `restoreFocus` (reinforce `open -a`) on every failed read before sleeping, so a missed activation gets retried instead of only polled.
- Shared helper, so e2e and other callers benefit without call-site changes.

## Tests

- Updated focus.test.ts polling cases for retry call counts (9 calls, 3 attempts).
- bun test focus*.test.ts: 19 pass.
- bun check src/cli/test/focus.ts: no errors.

## Coordinator must verify

- Run `bun run e2e` on a quiet machine to confirm no "focus restore missed" line.
- Capture timing in e2e (guardFocus at module load) unchanged; if misses persist, capture should move to just before probe launch, but that requires updating the focus-enforce static guard.