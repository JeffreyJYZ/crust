# Focus restore e2e audit

## Changed files
- src/cli/test/focus.ts: restoreFocus and restoreFocusVerified no longer activate Ghostty when no app was captured; a missing capture returns without touching focus.
- scripts/harness/focus.test.ts: updated fallback expectation to no-op; added no-capture case.
- scripts/harness/focus-restore.test.ts: added no-capture verified case.
- Assigned scripts/*: changed `restoreFocus(frontmost)` and `restoreFocus(before)` calls to `restoreFocus(..., { activated: true })`.

## Checks run
- bun test scripts/harness/focus.test.ts scripts/harness/focus-restore.test.ts scripts/harness/focus-enforce.test.ts: 25 pass.

## Unverified
- Activated flag classification is coarse: every assigned script now passes activated true. Passive capture scripts, if any, were not individually reviewed.
- No GUI apps launched; focus behavior verified by fake-IO unit tests only.