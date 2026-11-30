# Lane A — platform hold: owners, TTL, release paths

Repo: `/Users/jyz/dev/worktrees/crust/merge-main`, branch `fix/occlusion-hold`. One tree, no worktree.
Contract (read first, it is authoritative): `docs/plan/occlusion-hold/00-contract.md`.

You own exactly these files, and no others:

```
src/platform/darwin/occlusion.ts
src/platform/darwin/occlusion-owner.test.ts
src/platform/darwin/snapshot-take.ts
src/platform/darwin/snapshot-occlusion.test.ts
src/platform/darwin/snapshot.ts
src/platform/darwin/window-adapter.ts
src/app-quit.ts
```

Lane B owns `src/plugins/testing*.ts` and will call your registry functions. Do not edit those files; if you need
a signature change on their side, write it in your report instead. Lane C owns docs and CHANGELOG; do not touch them.

## What to build

The hold mechanism the contract specifies, at the platform layer:

1. A long-lived hold that acquires both existing ref-counted owners (`occlusion.ts:71`, `:83`) and keeps the
   composited bit up for its whole lifetime — not one capture.
2. A TTL that cannot be infinite, defaulting per the contract, with a timer that releases on expiry.
3. Explicit release by holder, idempotent, and correct when two holders (capture plus long hold, or two long
   holds) overlap: the last release is what clears a bit, and one holder must never restore another's.
4. Release on every terminal path the contract lists: TTL, explicit, window close (`window-adapter.ts:89-90`),
   `before-quit` (`app-quit.ts:16-25`), partial-acquire rollback, and the test gate being off.
5. Named errors from code, exactly as the contract names them, including `occlusion-unavailable` when the private
   selector is absent — today that string exists only as prose in `SKILL.md:454`.
6. Hermetic tests: a fake sender/owner where possible so TTL and release paths are proven without a GUI. A test that
   needs a real window must not front the app and must go through `probe-run -c` if it launches anything.

Read `occlusion.ts` and `snapshot-take.ts` fully before editing; the capture path's `done()` ordering is load-bearing.

## Rules

- `rg` not `grep`/`find`; scoped paths. No `sed`, no ad-hoc `python3`.
- `bun fmt <your paths only>` — never a repo-wide `bun fmt`.
- Run only your own test files during the loop, e.g. `bun test src/platform/darwin/occlusion-owner.test.ts`, plus
  `bun check` on the files you touched. The coordinator runs the full gate.
- Keep every file at or under 200 lines (`bun run check:lines` is the gate). Split by responsibility, never by
  trimming a comment that records a measured reason.
- Preserve the 200-line cap and existing behaviour for `window.capture`.
- No commit, no push, no CI watch, no PR. Report and stop.

## Deliverable

Write a short `docs/plan/occlusion-hold/A.md` as you go (what you changed, the tests you added, exact commands you
ran and their verdict), then reply with 8 lines max plus anything you need from lane B.
