# Lane T: the `--site` crawl

Implement the crawl half of `docs/plan/wrap-offline/site-mode.md`, on top of the merged SPA fallback
(`browser.spaFallback`) and the merged root-absolute asset placement.

## Deliverables

- `src/cli/wrap-site.ts` plus whatever siblings the 200-line cap needs, and their tests
- CLI: `--site`, `--depth <n>`, `--max-pages <n>`, `--max-bytes <n>`; `--site` alone means depth 1,
  50 pages, 64 MiB
- docs: the wrap guide, the config reference for `browser.spaFallback`, and `site/public/SKILL.md`

## Behaviour

- Start from the given URL, bundle it exactly the way the single-page path does, then discover
  `<a href>` and `<area href>` in each bundled document, resolved against that page, same origin,
  http(s) only, fragments and `mailto:`/`tel:`/`javascript:` skipped.
- Depth and page caps stop the crawl; every skipped link is counted under its reason (external,
  depth, page cap, byte cap, non-2xx, non-html). Never silent.
- Write each page as the single-page path would: `<path>/index.html` for a directory-shaped path.
- Set `browser.spaFallback` to the entry when `--site` is used, so an uncrawled client-side route
  serves the shell; leave it unset otherwise.
- Fail the run when zero pages bundle, the way zero assets already fails.
- Print the report: pages written, pages skipped with reasons, assets written, bytes, and every
  external host by name.

## Tests

1. A page linking two others at depth 1 bundles three pages; depth 0 bundles one.
2. An external link is counted as skipped and never fetched.
3. The page cap stops the crawl and is named.
4. A page that 404s is counted and does not abort the run.
5. A directory-shaped path still writes `index.html`.
6. `--site` sets the fallback in the generated config; a plain wrap does not.
7. Zero pages fails.

## Rules

- One tree, no worktree. No sleep, no sed, no python3, no force-push, no tag or release.
- Do not edit `templates/wrap/public/**`; another lane owns the visuals.
- `bun check`, `bun run check:lines`, the wrap tests, `site:build` and `check:links` must pass.
- Open a PR with `--body-file` from a scratch file and report the seven test outcomes, a real crawl
  report from a small site, and the PR URL.