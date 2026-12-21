# Fix missing verified focus restore in e2e harness

Repository `/Users/jyz/dev/crust`, branch `fix/e2e-focus-restore` (built on `fix/audit-2026-12-21`). Read `/Users/jyz/dev/crust/AGENTS.md` first.

Root cause from gate log and read-only investigation:
- `scripts/butter-sweep-ax.test.ts` uses `runSweepWithFocus` with verified restore and returned focus, logging `restore: landed=true name=OpenCode`.
- `scripts/e2e.ts` launches the built `examples/hello/.../Hello crust.app`. The app defaults to `activate: "first"` and takes focus. `scripts/e2e.ts` arms `guardFocus()` and calls unverified `restoreFocus(frontmost)` in `finally`, with no `activated` argument and no read-back. `restoreFocus` uses `open -a` which returns before activation settles and skips fullscreen captures when `activated !== true`. So focus can remain on the launched app with no failure reported.

Task:
1. Fix `scripts/e2e.ts` to use the verified restore path from `scripts/harness/focus.ts`, following the proven pattern in `scripts/butter-sweep-focus.ts`. Pass the activated flag so an activated fullscreen app is restored, read the result back, and log the verified outcome naming the app actually seen. Keep cleanup in a `finally` that survives throws, assertions and timeouts. Check `guardFocus` behavior and `scripts/e2e-detail.test.ts` or other fake-IO tests for existing expectations.
2. Add or update a targeted unit test with fake IO only to pin the verified restore call and fullscreen activated behavior. Do not launch an app, do not call `open -a`, do not run `bun run e2e` locally because that takes focus on the user's screen. Targeted tests must use fake IO only.
3. Run targeted checks in the foreground only: relevant unit test(s), `bun check` for affected TS if useful, and `bun run check:lines`. Do not run the full gate; CI will run the full gate.
4. Do not commit or push; report exact diff, test command and output.

Shared rules:
- DO NOT WASTE TURNS: do as much as possible in one turn/response, batch independent calls, chain dependent steps, never yield between them.
- Never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
- Never use `sed`; use `read` or `sd`. Never use `grep`/`find`; use `rg`/`fd`. Never use a bare `true` command.
- No background shells. Never start a CI watch. Never ask a human.
- Never use `agent-desktop`, move a cursor, synthesize input, or take GUI focus.
- One writer per file. Only edit `scripts/e2e.ts` and any assigned targeted test/helper files you add for it. Do not edit unrelated files.
- No em dash in files, comments or messages; use comma, colon or full stop.
