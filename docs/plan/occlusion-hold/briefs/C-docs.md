# Lane C — docs and CHANGELOG for the occlusion hold

Repo: `/Users/jyz/dev/worktrees/crust/merge-main`, branch `fix/occlusion-hold`. One tree, no worktree.
Contract (read first, it is authoritative): `docs/plan/occlusion-hold/00-contract.md`.

You own exactly these files, and no others:

```
site/public/SKILL.md
site/app/docs/reference/api-testing/page.mdx
site/app/docs/reference/api-window/page.mdx
CHANGELOG.md
```

Do not touch any `src/` file. Lanes A and B are writing those right now; a docs lane that edits code is the defect.

## What to write

1. `CHANGELOG.md`: the `## [0.2.29]` section the contract fixes, one bullet per user-visible change, naming the
   symptom and what changed — not the PR number. Read `scripts/check-changelog.ts` and
   `scripts/release/changelog.ts` and follow the exact heading format the gate parses, then prove it with
   `bun run check:changelog`.
2. `site/public/SKILL.md`: document `testing.hold` / `testing.release` — names, arguments, TTL default and bounds,
   the `CRUST_TEST=1` gate, the production refusal, and every named error. `SKILL.md:450-463` is where the occlusion
   prose and the `occlusion-unavailable` mention live today; make that prose match code that now exists.
   Also state the rule the verified report established: a hold is for driven runs and pixel work, not for
   performance numbers — an inactive window renders 0 fps once it suspends again.
3. `site/app/docs/reference/api-testing/page.mdx`: the command reference entries, in the same shape as the
   neighbouring commands.
4. `site/app/docs/reference/api-window/page.mdx`: the line that says a long-lived hold "belongs to the perf harness
   … not to a screenshot command" is now half-true — the hold exists, the capture command still holds only for one
   shot. Rewrite it to point at `testing.hold`, without claiming capture holds across commands.

Use only the API names the contract records. If the contract and lane B's real implementation diverge, follow the
contract and say so in your report rather than inventing a third name.

## Rules

- `rg` not `grep`/`find`; scoped paths. No `sed`, no ad-hoc `python3`.
- Site docs: `bun run site:build` and `bun run check:links` are the gate; run them if `site/node_modules` exists,
  otherwise report that and do not install into a tree lanes are building in.
- No commit, no push, no CI watch, no PR. Report and stop.

## Deliverable

Write `docs/plan/occlusion-hold/C.md` as you go, then
reply with 6 lines plus the exact CHANGELOG heading you used and the `check:changelog` verdict.
