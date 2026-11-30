# Lane C — docs and CHANGELOG progress

Tree: `/Users/jyz/dev/worktrees/crust/merge-main`, branch `fix/occlusion-hold`, HEAD `9d2d93b`.
Owned files: `CHANGELOG.md`, `site/public/SKILL.md`, `site/app/docs/reference/api-testing/page.mdx`,
`site/app/docs/reference/api-window/page.mdx`. No `src/` edits, no commit, no push, no CI watch.

Contract read first: `docs/plan/occlusion-hold/00-contract.md` — authoritative for API names, args,
errors and the `0.2.29` heading. Gate formats read from `scripts/check-changelog.ts`,
`scripts/release/changelog.ts`, `scripts/skill.ts`, `scripts/line-cap.ts`.

## Facts driving the docs

- `testing.hold { label, ttlMs? }` → `{ ok: true, label, ttlMs, expiresAt }`;
  `testing.release { label }` → `{ ok: true, label, released: true }`.
- `label` required, non-empty, no first-window default; it is the hold registry key.
- `ttlMs` integer `1..600000`, default `30_000`; out-of-range is `bad-request`, never clamped.
- Hold takes both the occlusion disable and the composited bit; no `prime` argument needed.
- Active duplicate label → `duplicate-label`; unknown/expired release → `not-found`.
- Production bundle → `occlusion-unavailable`; missing `_setOcclusionStateIsVisible:` →
  `prime-unavailable`; gate off → `unknown-plugin`.
- Release paths: TTL expiry, `testing.release`, window close, app exit.
- Verified rule: hold is for driven runs and pixel work, not performance numbers — once an inactive
  window suspends again it renders 0 fps.
- `check:changelog` needs the current `0.2.28` section (present) and exact `## [x.y.z]` headings;
  contract fixes `## [0.2.29]`.
- `site/node_modules` is MISSING → `site:build` and `check:links` cannot run without installing into
  a tree lanes A and B are building in; report, do not install.
- `site/**/*.mdx` is under `check:lines` (200-line cap); keep both pages well under it.
- `SKILL.md` command table between `skill:commands` markers is generated; prose outside is mine, so
  `skill:check` stays untouched.

## Status

- [x] Read brief, contract, gate scripts, all four owned files, tree state.
- [x] `CHANGELOG.md`: `## [0.2.29] — 2026-11-30`, two bullets (the hold pair, named refusals).
- [x] `SKILL.md`: capture occlusion code aligned, long-lived hold paragraph with TTL/bounds,
  named errors (including the platform `not-implemented`), two testing-table rows, perf-number rule.
- [x] `api-testing/page.mdx`: two command rows, `Holding a window open for a run` section with
  bounded TTL and all named errors, gate/table/refusals caveats; 101 lines, under the 200 cap.
- [x] `api-window/page.mdx`: capture's absent selector now `occlusion-unavailable`; long-lived hold
  points at `testing.hold` while `capture` stays one-shot; 100 lines, under the cap.
- [x] Gates: `bun run check:changelog` PASS (4 tags documented); `git diff --check` on my four files
  clean. `bun run skill:check` passed while only the four docs were edited; on a later re-run it
  failed on lane code, not docs — `src/platform/darwin/hold-registry.ts:140`
  `ReferenceError: Cannot access 'occlusionOwner' before initialization`, thrown while the script
  imports the live registry. No `src/` edit made; reported to coordinator.
- [ ] `site:build` / `check:links` — NOT RUN: `site/node_modules` is missing and installing would
  write into a tree lanes A and B are building in. Nothing was installed.
- [x] Contract vs landed implementation: read-only diff of `src/platform/darwin/occlusion.ts`,
  `src/plugins/testing-types.ts`, `src/plugins/testing-args.ts` (lanes A/B in flight) — names,
  messages, codes and TTL bounds match the contract, so no third name was invented. No `src/` edit.
