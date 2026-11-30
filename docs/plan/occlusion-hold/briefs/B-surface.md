# Lane B — app-facing surface: testing commands, refusal, errors

Repo: `/Users/jyz/dev/worktrees/crust/merge-main`, branch `fix/occlusion-hold`. One tree, no worktree.
Contract (read first, it is authoritative): `docs/plan/occlusion-hold/00-contract.md`.

You own exactly these files, and no others:

```
src/plugins/testing.ts
src/plugins/testing-types.ts
src/plugins/testing-args.ts
src/plugins/testing-darwin.ts
src/plugins/testing-hold.test.ts        (new)
src/plugins/testing-gate.test.ts
```

Lane A owns `src/platform/darwin/*` and `src/app-quit.ts` and supplies the registry functions you call. Do not edit
those; if a signature you need does not exist, write the exact shape you want in your report and call the contract's
name for it. Lane C owns docs and CHANGELOG; do not touch them.

## What to build

The app-facing surface the contract specifies:

1. `testing.hold` and `testing.release` commands with the exact argument names, types, label rules and defaults
   the contract records. Validation errors named as the contract names them.
2. The test gate: these commands exist only under `CRUST_TEST=1`, matching how the existing testing commands and
   the `activation`/`prime` switches are gated. Quote the existing gate in your report and reuse it rather than
   inventing a second one.
3. Production refusal: in a shipped bundle the hold must be refused the way `prime` is refused
   (`snapshot-take.ts` / `snapshot.ts` guard). Same honesty — a named error, not a silent no-op.
4. Every error the contract lists, raised from the right place with a message a caller can act on, including
   `occlusion-unavailable`, `duplicate-label`, `not-found` and `bad-request`.
5. Tests: refusal in a shipped-shaped context, gate off, duplicate label, release of an unknown or expired label,
   bad TTL, and a happy path driven through the fake adapter. Hermetic — no GUI, no focus.

Match the existing testing-command shape: read `testing.ts`, `testing-args.ts`, `testing-darwin.ts` and the
`TestingAdapter` type before writing anything.

## Rules

- `rg` not `grep`/`find`; scoped paths. No `sed`, no ad-hoc `python3`.
- `bun fmt <your paths only>` — never a repo-wide `bun fmt`.
- Run only your own test files during the loop, plus `bun check` on touched files. The coordinator runs the full gate.
- Every file at or under 200 lines, tests included. Split by responsibility.
- No commit, no push, no CI watch, no PR. Report and stop.

## Deliverable

Write `docs/plan/occlusion-hold/B.md` as you go (surface, names, errors, gate, tests, commands run and verdict),
then reply with 8 lines max plus the platform-layer signature you need from lane A, if any.
