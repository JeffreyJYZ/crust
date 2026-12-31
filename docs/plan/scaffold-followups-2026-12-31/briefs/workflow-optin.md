# Lane: workflow opt-in and addable later

Repo: `/Users/jyz/dev/crust`, branch `fix/scaffold-followups`. Load the crust skill first if available.

DO NOT WASTE TURNS: do as much as possible in one turn/response - batch every independent call, chain dependent steps, never yield between them.
Search rule: never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
No background shells. No GUI or focus launches. Do not run the full gate; run targeted tests only.
Use `bun`, never npm. Never use blocked commands (`grep`, `find`, `sed`, `du`, shell `read`, `|| true`). Use `rg`/`fd`/read tool instead.
Tabs, 4 wide, line length <=100, files <=200 lines, no em dashes.

## Goal

The GitHub release workflow currently ships in every scaffold. Make it opt-in at init and addable to an existing app later.

## Required CLI contract

1. Remove `.github/workflows/release.yml` from all seven templates (`templates/default`, `react`, `next`, `svelte`, `vue`, `solid`, `wrap`). `crust init` without the new flag must not create `.github/`.
2. Store one canonical workflow file at `templates/workflows/release.yml` (same content as the old per-template file). It must be embedded by the standalone build through the existing `--asset=templates`; verify how `listAssets`/`readAsset` find it on disk and embedded.
3. Add boolean init flag `--github`: `crust init <dir> --github` (with any scaffold or plain) writes `.github/workflows/release.yml` in addition to the template. Help describes it as `init only: also write the GitHub release workflow`. `--github` on any non-init command is refused with `--github only applies to init`. Default templates and default init do not write the workflow.
4. Add command `crust workflow [dir]`: writes only `.github/workflows/release.yml` into an existing directory (default cwd; positional dir and `--dir` accepted, refusing both together like init). Create parent directories, print the created relative path. Refuse if the file already exists, never overwrite. Give it a clear one-line description in the command table/help and update command table tests and examples if required.
5. Keep a single shared helper for writing the workflow (asset read + write) so init and workflow cannot drift.

## Files you own

- `templates/*/.github/**` (delete), new `templates/workflows/release.yml`
- `src/cli/**` including tests and CLI contract rows
- `scripts/build-standalone.ts` only if asset embedding/proof needs changes
- `site/public/SKILL.md` (run `bun run skill` for the command table and update its prose about init/workflow and the new template log lines)
- `docs/plan/scaffold-followups-2026-12-31/reports/workflow-optin.md` (your report)

Do not touch `templates/*/main.ts`, `templates/*/crust.config.ts`, `examples/**`, `site/app/docs/**`, or `scripts/release/template-frameworks.test.ts` / log-matching scripts owned by another lane.

## Docs facts you can rely on

Another lane is changing template logs to exactly:
- command: `console.log(`greet: ${answer}`);`
- ready: `console.log("window open");`
- window-all-closed: `console.log("window closed; quitting");`
- examples/hello ready: `console.log("window open");`

Update SKILL.md lines that quote the old padded log output or old security example only if needed, no unrelated reflow.

## Verification

- Targeted CLI tests and template tests for no-workflow default, `--github`, and `crust workflow`.
- Confirm `bun run skill:check` passes and `bun check` on changed files (or repo scope `bun check`) is clean.
- Write a concise report with commands run and results.
