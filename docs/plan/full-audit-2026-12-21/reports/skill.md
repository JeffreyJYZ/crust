# Lane 2: skill audit

## Summary

- `bun run skill:check` passes: the generated command table between the markers is current and frontmatter is installable.
- `bun run scripts/check-links.ts` passes: 71 routes, all internal links resolve.
- One medium documentation gap: `site/public/SKILL.md` CLI table omits the `crust migrate` command even though the CLI ships it.
- One low completeness gap: the prose testing-command table omits several commands that the generated namespace table lists (`drag`, `dragEnter`, `dragOver`, `dragLeave`, `drop`, `eval`, `clickWindow`, `makeKey`, `pointerDown`, `pointerMove`, `pointerUp`).
- No stale version pins found: quickstart and install snippets use `v0.2.64`, matching `package.json`.
- No packaging mismatch found for the checked-in skill source: it is served from `site/public/SKILL.md` and referenced by README; `package.json` files list does not include it, which matches the documented website path rather than a package-local skill.

## Findings

### Medium: SKILL.md CLI table omits `crust migrate`

- Severity: medium
- Location: `site/public/SKILL.md:402` (CLI table)
- Claim/expectation: the CLI table is the user-facing command list for the skill.
- Actual: `crust migrate --check [dir] [--json]` exists and is documented by `crust migrate --help`, but has no row in the SKILL.md CLI table.
- Evidence: `src/cli/index.ts` registers `migrate`; `bun run src/cli/index.ts migrate --help` prints `crust migrate --check [dir]` with `--json`.
- Impact: an agent following SKILL.md cannot discover the Electron migration command.
- Suggested fix: add a row such as `crust migrate --check [dir] [--json]` to the CLI table, matching the help output.

### Low: prose testing table is incomplete

- Severity: low
- Location: `site/public/SKILL.md:650` (testing command table)
- Claim/expectation: the table lists the testing commands an app can drive.
- Actual: the generated command table at `site/public/SKILL.md:342` includes `drag dragEnter dragOver dragLeave drop eval clickWindow makeKey pointerDown pointerMove pointerUp`, but the prose table at line 650 omits them.
- Evidence: `scripts/skill/registry.ts` reads the live registry; `bun run skill:check` passes with those names present.
- Impact: an agent reading only the prose table misses drag, eval, clickWindow, makeKey and pointer commands.
- Suggested fix: extend the prose table to include the omitted commands with their arg/answer shapes, or state that the generated table above is authoritative.

## Verification coverage

Inspected:
- `site/public/SKILL.md` full file
- `scripts/skill.ts`, `scripts/skill/registry.ts`, `scripts/skill/render.ts`, `scripts/skill/frontmatter.ts`
- `package.json`
- CLI help for `crust`, `crust build`, `crust migrate`, `crust perf record`
- `src/index.ts`, `src/plugins/index.ts`, `src/native/*.ts`, `src/config/types-testing.ts`, `src/runtime-shim.ts`, `src/plugins/core.ts`
- targeted commands: `bun run skill:check`, `bun run scripts/check-links.ts`

Could not verify:
- full site build (`site:build`) was not run; link check only.
- no edit was made; report only.