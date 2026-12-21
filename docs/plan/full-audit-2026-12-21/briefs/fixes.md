# Audit fixes and remaining docs coverage

Repository: `/Users/jyz/dev/crust`, branch `fix/audit-2026-12-21`, based on `c1894bb8`. Read `/Users/jyz/dev/crust/AGENTS.md` first. Reports live under `/Users/jyz/dev/crust/docs/plan/full-audit-2026-12-21/reports/`.

Shared rules:
- DO NOT WASTE TURNS: do as much as possible in one turn/response, batch every independent call, chain dependent steps, never yield between them.
- Never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
- Never use `sed`; use `read` or `sd`. Never use `grep`/`find`; use `rg`/`fd`. Never use a bare `true` command.
- No background shells of any kind; run targeted foreground checks only. Never start a CI watch. Never ask a human.
- Never use `agent-desktop`, move a cursor, synthesize input, or take GUI focus.
- Do not run the full crust gate. Targeted checks are fine; the coordinator runs the full gate.
- No em dash in files, commits, PR text, report text or comments; use comma, colon or full stop.
- One writer per file. Only edit files assigned to your lane. Do not commit or push; the coordinator stages explicit paths and runs the gate.
- Reports and briefs are archives: never edit an existing report or brief.
- Every report finding names severity, location file:line, claim vs actual with evidence, impact and suggested fix. Do not edit product source from an audit lane.

## Lane A: docs remaining-page audit

Read-only. Read `/Users/jyz/dev/crust/docs/plan/full-audit-2026-12-21/reports/docs.md` to see what lane 1 already covered. That report says it did not exhaustively read every one of the 72 doc pages. Finish the full audit by checking the remaining pages under `site/app/docs/**` plus `README.md` for concrete factual mismatches against code, existing links, stale versions, wrong commands, wrong config keys, wrong platform claims, and missing user-facing docs. Ensure every doc page is accounted for by listing pages in the report coverage section or by naming those already verified in the first report.

Write `/Users/jyz/dev/crust/docs/plan/full-audit-2026-12-21/reports/docs-remaining.md` with complete findings and a coverage list. Do not edit any other file.

## Lane B: docs fixes

Own only `site/app/docs/start/first-app/page.mdx` and `site/app/docs/guides/frontend/page.mdx`. Fix the two verified findings in `reports/docs.md`:
1. Plain scaffold file count: verify current `crust init` written files, then correct "seven files" to the true count and make sure surrounding wording stays accurate.
2. React scaffold file list: add `.github/workflows/release.yml` to the enumerated list, matching the actual scaffold contents.
Keep changes minimal and factual, preserve prose style and formatting, no em dash. Run any targeted check you need; report files changed and diff summary.

## Lane C: skill fixes

Own only `site/public/SKILL.md`. Fix the verified findings in `reports/skill.md`:
1. Add the missing `crust migrate --check [dir] [--json]` row to the CLI table, matching `crust migrate --help` output exactly.
2. Complete the prose testing-command table with the omitted commands (`drag`, `dragEnter`, `dragOver`, `dragLeave`, `drop`, `eval`, `clickWindow`, `makeKey`, `pointerDown`, `pointerMove`, `pointerUp`) with their actual arg/answer shapes from the live registry/help, or make the prose point to the generated table as authoritative while preserving the useful command list. Prefer adding accurate rows if the existing style supports it.
Run `bun run skill:check` in the foreground and report its result plus files changed.

## Lane D: website fixes

Own only `site/app/(home)/page.mdx` and `site/app/layout.tsx`. Fix the concrete factual defects in `reports/website.md`:
1. Landing page stale "compiled at launch" claim: replace with current shim behavior matching README and platforms docs (prebuilt shim loads first; TinyCC compiles at launch only when none is present).
2. Landing tagline and root metadata description that imply macOS only: broaden accurately to current supported platforms from README/platforms docs, keeping wording natural and concise.
Do not add sitemap, robots, Open Graph, output tracing config, or other optional audit notes; report only, not this fix task. Preserve formatting and no em dash. Report files changed and diff summary.
