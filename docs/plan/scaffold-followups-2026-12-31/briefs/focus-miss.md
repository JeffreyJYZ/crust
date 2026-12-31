# Lane: investigate focus restore miss

Repo: `/Users/jyz/dev/crust`, branch `fix/scaffold-followups`. Load the crust skill first if available.

DO NOT WASTE TURNS: do as much as possible in one turn/response - batch every independent call, chain dependent steps, never yield between them.
Search rule: never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
No background shells. No GUI launches and no focus-stealing probes; use fake IO unit tests and source reasoning. Do not run the full gate.
Use `bun`, never npm. Never use blocked commands (`grep`, `find`, `sed`, `du`, shell `read`, `|| true`). Use `rg`/`fd`/read tool instead.
Tabs, 4 wide, line length <=100, files <=200 lines, no em dashes.

## Symptom

The full local gate ran `bun run e2e` (`scripts/e2e.ts`). Its 7 assertions passed, but it printed:

`e2e: PASS  7/7 assertions  2.1s`
`e2e: focus restore missed name=WeChat`

The user reports one check did not return focus afterwards. Focus restore and its verification are supposed to return focus to the captured app on every check; never attribute a miss to the user.

## Task

Find the root cause in the focus capture/restore path used by `scripts/e2e.ts` (and shared helpers it calls) and fix it. Inspect `scripts/e2e.ts`, `src/cli/test/focus.ts`, `src/cli/test/guard*.ts`, `scripts/harness/focus*.ts` and relevant tests. Look closely at capture timing, `guardFocus` exit/signal handlers, `restoreFocusVerified` polling/attempts, `open -a` behavior, and whether the e2e child app or build step can steal/leave focus or change the captured target. Add or update fake-IO unit tests pinning the fixed ordering/behavior. If the bug also affects other harness callers, fix the shared helper so they all benefit.

Do not add new GUI launches to verification. Run targeted unit tests and typecheck.

## Files you own

- `scripts/e2e.ts` and focus tests around it if needed
- `src/cli/test/focus.ts`, `src/cli/test/guard.ts`, `src/cli/test/guard-*.ts` and their tests
- `scripts/harness/focus*.ts` and their tests
- `docs/plan/scaffold-followups-2026-12-31/reports/focus-miss.md` (your report)

Do not touch CLI argv/workflow files (another lane owns `src/cli/argv.ts` and workflow work) or CSS/template files.
Report root cause, fix, tests run, and anything the coordinator must verify.
