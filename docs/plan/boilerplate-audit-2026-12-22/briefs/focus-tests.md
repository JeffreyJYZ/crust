# Fix focus theft in butter-sweep tests

Read `/Users/jyz/dev/crust/AGENTS.md` first. Follow the shared rules in `/Users/jyz/dev/crust/docs/plan/boilerplate-audit-2026-12-22/briefs/shared.md` (no banned tools, no background shells, no commit/push, edit only assigned files, no em dash, targeted foreground checks only).

Root cause observed in the full `bun run test` run: the user was in OpenCode (frontmost), and focus ended on Ghostty. `scripts/butter-sweep-ax.test.ts` correctly captured and restored OpenCode (`restore: landed=true name=OpenCode`), but later `scripts/butter-sweep.test.ts` spawned a real AppKit child via `runSweepProbe` with no focus capture or restore. Even under the prohibited activation policy, when that child exits macOS can activate the next app in z-order (Ghostty). `scripts/butter-sweep-activation.test.ts` also spawns a real child with fake focus IO, so it performs no real restore either.

Own only:
- `scripts/butter-sweep.test.ts`
- `scripts/butter-sweep-activation.test.ts`
- `scripts/butter-sweep-focus.ts`
- `scripts/butter-sweep-focus.test.ts`
- `scripts/butter-sweep-ax.test.ts`
- `scripts/butter-sweep-run.ts`
- `scripts/butter-sweep-helpers.ts`

Task:
1. Make every test in these files that spawns a real GUI child capture the real frontmost app before the spawn and restore that captured app with the verified restore after the child is fully dead, including when activation is off. `scripts/butter-sweep.test.ts` should use the same focus wrapper as the AX test (or a shared helper) and restore the captured app, not leave macOS to choose Ghostty. Decide the `activated` flag carefully: a prohibited-activation child still caused a frontmost change on exit, so the restore must not skip a fullscreen captured app if the user's app is fullscreen.
2. Keep `scripts/butter-sweep-activation.test.ts`'s fake-IO assertions meaningful; if it must spawn a real child, wrap that spawn with real focus capture/restore outside the fake wrapper, or otherwise ensure the real test cannot leave focus on Ghostty. Do not weaken the activation-off proof.
3. Add or update fake-IO unit tests in `scripts/butter-sweep-focus.test.ts` to pin the ordering: capture before spawn, verified restore after reap, captured app restored when activation is off. Do not run the real activating test locally if it would steal focus; targeted unit tests with fake IO are fine. If you can prove the non-activating child now restores without changing the user's frontmost app, say exactly how; otherwise state what the coordinator should verify.
4. Write a concise report to `docs/plan/boilerplate-audit-2026-12-22/reports/focus-tests.md` with root cause evidence, files changed, checks run, and any unverified items. Do not edit any other file. Report exact diff and checks in the final message.
