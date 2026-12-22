# Harden focus restore across e2e and probe scripts

Read `/Users/jyz/dev/crust/AGENTS.md` first. Follow the shared rules in `/Users/jyz/dev/crust/docs/plan/boilerplate-audit-2026-12-22/briefs/shared.md` (no banned tools, no background shells, no commit/push, edit only assigned files, no em dash, targeted foreground checks only).

Context: the user was in OpenCode and a test returned focus to Ghostty. `scripts/butter-sweep*.test.ts` is handled by another lane; this lane audits the other scripts that launch or activate GUI apps and restore focus. Many `scripts/e2e*.ts`, `scripts/probe-*.ts`, `scripts/capture-*.ts`, `scripts/demo.ts`, `scripts/first-run.ts`, and `scripts/browser/wrap-capture.ts` call the old unverified `restoreFocus(frontmost)` without the `activated` flag, and `restoreFocus` falls back to `FALLBACK_APP` (Ghostty) when capture failed. The verified helper exists in `scripts/harness/focus.ts` / `src/cli/test/focus.ts`.

Own only:
- `scripts/e2e*.ts` (all e2e scripts, including e2e.ts already partially fixed; do not touch `scripts/butter-sweep*.ts` owned by the other lane)
- `scripts/probe-*.ts`
- `scripts/capture-*.ts`
- `scripts/demo.ts`
- `scripts/first-run.ts`
- `scripts/browser/wrap-capture.ts`
- `src/cli/test/focus.ts`
- `scripts/harness/focus.test.ts`
- `src/cli/test/focus.test.ts` (if it exists; find its real path before editing)

Task:
1. Audit every caller in scope that launches or activates a GUI app. For each, ensure focus is captured before any activation, restored in a `finally`/signal-safe path that survives throws and timeouts, and uses the verified restore helper with the correct `activated` flag (`true` when the probe/app can activate, including fullscreen captures). Do not break tests that intentionally assert focus unchanged for passive launches.
2. Fix the fallback that moves the user's focus to Ghostty when capture failed: decide and implement a safe behavior in `src/cli/test/focus.ts` (for example, do not activate an unrelated fallback app when no frontmost app was captured, or only fall back when the caller explicitly asks for a fallback). Keep `scripts/butter-sweep-focus.test.ts` passing if it asserts `FALLBACK_APP` behavior; if that assertion is in another lane's file, report the exact contract instead of editing it. Add or update focus unit tests with fake IO to pin the no-capture behavior and the verified restore path.
3. Do not launch GUI apps locally to verify; use fake-IO tests and static checks. Report every file audited, defects found, fixes applied, checks run, and unverified items in `docs/plan/boilerplate-audit-2026-12-22/reports/focus-e2e.md`. Do not edit any other file. Report exact diff and checks in the final message.
