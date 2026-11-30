# Contract brief — app-facing occlusion hold (fix, not verification)

Repo: `/Users/jyz/dev/worktrees/crust/merge-main`, branch `fix/occlusion-hold` (already created from `main` at `9d2d93b`).
One tree, no worktree. You own the contract file only; implementation lanes follow you.

## The bug (verified 2026-11-30, three lanes)

A harness that drives a packaged app with `testing.activation: "none"` cannot keep the view composited for
a run. `window.capture` accepts `ignoreOcclusion` and `prime`, but both are released in `done()` before the
capture answers (`snapshot-take.ts:79,103-131`). The ref-counted owners exist (`occlusion.ts:71`, `:83`,
sharing one `OcclusionSender`) but nothing app-facing holds them long-lived. `testing-live-occlusion.ts` is
unexported and used only by its own test. Result: the driver's `requestAnimationFrame` poll suspends and
the run dies; leaving activation on works but fronts the app ~11 s per run.

`prime`'s measurement is real and stays: never-composited window keeps `occlusionState` 8192, the private
selector flips it to 8194 (`126_snapshot_prime.c:6-12`).

## Hard requirements

1. Harness-only long-lived hold, app-facing, reachable from a packaged app **only** under the test gate.
2. Bounded lifetime: a TTL that cannot be infinite, plus an explicit release.
3. Refused in a shipped bundle exactly the way `prime` is refused — same guard, same honesty.
4. Named error `occlusion-unavailable` when the private selector is absent, raised from code (it exists
   today only as prose in `SKILL.md:454`).
5. Released on every terminal path: TTL expiry, explicit release, window close, app exit, a refused or
   failed command, and the test gate being off. No path may leak a held bit.
6. Safe under concurrency: two captures, or two labels, must not restore each other's bit; a duplicate
   label and a release of an unknown label each get a defined answer.
7. `site/public/SKILL.md`, `site/app/docs/reference/api-window/page.mdx` (or the right page) and
   `CHANGELOG.md` updated in the same commit as the code.

## Decide, with `file:line` evidence — do not invent a shape

- One surface or two? A `testing` command pair (`hold`/`release` by label) versus a `crust.config.ts`
  key under `CRUST_TEST=1`, or a command pair backed by a config default. Read how the testing namespace
  registers commands today, how `activation`/`prime` are gated, and how config keys are validated;
  pick the shape that matches the existing ones. State the runner-up and the one reason it lost.
- Exact names: command names, argument names and types, label rules, TTL units and default, what a
  second hold with the same label does, what release-with-unknown-label answers.
- Exact error codes and their messages: production refusal, selector absent, gate off, bad label,
  TTL already expired. Name the file and function that raises each.
- Which owner the hold reuses: the existing occlusion owner, prime owner, or a third owner. Justify from
  `occlusion.ts` and `snapshot-take.ts` so a capture racing a long hold stays correct.
- Whether one hold also implies compositing. An occlusion hold alone stops suspension; a never-activated
  window still lacks the composited bit. Say whether the contract requires `prime` alongside the hold,
  and whether the hold keeps the bit up or the app must capture to wake it.
- Which CHANGELOG heading the release gate wants while `package.json` is still `0.2.28`: read
  `scripts/check-changelog.ts` and `scripts/release/changelog.ts` and quote the rule.

## File ownership for the lanes that follow (propose, do not implement)

Name three disjoint sets:
- A: platform hold, owner wiring, TTL and release paths, unit tests.
- B: app-facing surface (testing command and/or config), production refusal, error names, refusal tests.
- C: docs and CHANGELOG only (`SKILL.md`, site page, `CHANGELOG.md`).
If A and B cannot be disjoint, say which single lane must own the overlap and why.

## Deliverable

`docs/plan/occlusion-hold/00-contract.md` — the decisions above in short sections, every claim carrying
`file:line`. No code changes, no branch, no commit, no test run beyond reading. Reply with a 10-line
summary plus the three file sets.

## House rules

`rg` not `grep`/`find`, `fd` for paths, no `sed`, no ad-hoc `python3`, every search scoped to a path.
Never `bun fmt` without a path list. Read a file before citing it. Do not touch the temp verification dirs.
