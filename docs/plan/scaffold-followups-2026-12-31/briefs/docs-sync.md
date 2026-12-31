# Lane: docs for workflow opt-in, logs and templates

Repo: `/Users/jyz/dev/crust`, branch `fix/scaffold-followups`. Load the crust skill first if available.

DO NOT WASTE TURNS: do as much as possible in one turn/response - batch every independent call, chain dependent steps, never yield between them.
Search rule: never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
No background shells. No GUI or focus launches. Do not run the full gate; run targeted checks only.
Use `bun`, never npm. Never use blocked commands (`grep`, `find`, `sed`, `du`, shell `read`, `|| true`). Use `rg`/`fd`/read tool instead.
Tabs, 4 wide where code examples use tabs, line length <=100 in code, no em dashes.

## What is changing (exact contract)

- GitHub release workflow is no longer written by default templates. Store one source at `templates/workflows/release.yml`.
- `crust init <dir> --github` opts in and writes `.github/workflows/release.yml` alongside the scaffold.
- `crust workflow [dir]` adds `.github/workflows/release.yml` to an existing app later (default cwd; refuses overwrite).
- Template log output is now plain:
  - greet: `greet: hello crust` (no padded columns, no `(page call answered)`)
  - ready: `window open`
  - shutdown: `window closed; quitting`
  - `examples/hello` plugin: `plugin: hello crust, from a plugin`
- All template `main.ts` entries no longer use `process.exit(1)` or mention Node types; failure exits through Bun's unhandled rejection.
- Security config comments in templates now explain: capabilities deny by default, the grant lets the main window call only `app:greet`, new commands need their action added (or broad `app:invoke`).

## Files you own

- `site/app/docs/**` (all affected docs pages under this tree)
- `README.md` only if it contains stale scaffold file lists or log examples
- `docs/plan/scaffold-followups-2026-12-31/reports/docs-sync.md` (your report)

Do not touch `site/public/SKILL.md`, `src/**`, `templates/**`, `examples/**`, or `scripts/**`; other lanes own them.

## Required doc updates

Update every affected page under `site/app/docs` found by targeted `rg`:
- release guide: workflow is opt-in via `crust init --github` and can be added later with `crust workflow`; no claim that init copies it into every scaffold.
- start/files page: remove `.github/workflows/release.yml` from scaffold file lists; document `--github` as an opt-in file and `crust workflow` as the add-later command.
- frontend guide: file count/list no longer includes the workflow; mention `--github` if it discusses scaffold output.
- wrap guide: remove workflow row from the scaffold table; mention `crust workflow` if useful.
- first-app and any log examples: update to the new plain log lines.
- permissions guide: keep the explanation consistent with the new template comments (capability `app` allows only `app:greet`; new commands need an action; `app:invoke` is broad).
- platforms page: update any quoted scaffold log line that no longer matches the new output.
- Check `site/app/docs/start/files/page.mdx`, `start/first-app/page.mdx`, `guides/frontend/page.mdx`, `guides/release/page.mdx`, `guides/wrap/page.mdx`, `guides/permissions/page.mdx`, `reference/platforms/page.mdx`, and any other real matches in that tree.

Keep edits targeted: no unrelated reflow, no new unresolved links, use existing docs style. Do not invent commands or flags beyond the contract above.

## Verification

- Re-run targeted `rg` to confirm no stale padded logs, `page call answered`, or default workflow claims remain under `site/app/docs`.
- If convenient run `bun run check:links` (foreground) and report.
- Write a concise report with files changed, searches run and results.
