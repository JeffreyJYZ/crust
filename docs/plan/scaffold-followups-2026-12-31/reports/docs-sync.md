# Report: docs-sync

## Files changed
- `site/app/docs/start/files/page.mdx` — removed `.github/workflows/release.yml` from all scaffold file lists; added `--github` opt-in and `crust workflow` add-later note; removed `process.exit(1)` from example.
- `site/app/docs/start/first-app/page.mdx` — updated greet log line to `greet: hello crust`; removed `process.exit(1)` from example.
- `site/app/docs/guides/frontend/page.mdx` — file count 9→8, removed workflow from list, added opt-in note.
- `site/app/docs/guides/wrap/page.mdx` — removed workflow row; added opt-in note.
- `site/app/docs/guides/release/page.mdx` — workflow described as opt-in via `--github`/`crust workflow`; "scaffolded workflow" wording updated.
- `site/app/docs/reference/platforms/page.mdx` — updated quoted log line to `greet: hello crust`.

## Searches run
- `rg '\.github/workflows/release\.yml' site/app/docs` → only legitimate file-path references remain.
- `rg 'page call answered' site/app/docs` → no matches.
- `rg 'every scaffold' site/app/docs` → no matches.
- `bun run check:links` → PASS, 71 routes, every internal link resolves.

## Result
Targeted doc sync complete; no stale padded logs or default-workflow claims remain under `site/app/docs`.