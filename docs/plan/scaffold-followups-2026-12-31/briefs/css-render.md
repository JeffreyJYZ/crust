# Lane: CSS consistency and rendered screenshots

Repo: `/Users/jyz/dev/crust`, branch `fix/scaffold-followups`. Load the crust skill first if available.

DO NOT WASTE TURNS: do as much as possible in one turn/response - batch every independent call, chain dependent steps, never yield between them.
Search rule: never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
No background shells. No GUI launches or focus-stealing apps; Chrome headless is allowed. Do not run the full gate.
Use `bun`, never npm. Never use blocked commands (`grep`, `find`, `sed`, `du`, shell `read`, `|| true`). Use `rg`/`fd`/read tool instead.
Tabs, 4 wide, line length <=100, files <=200 lines, no em dashes.

## Part 1: unify the minimal CSS

The six scaffold stylesheets must be byte-identical canonical minimal CSS (white background, `#111` text, system sans, monospace answer, clean black button):
- `templates/default/public/style.css`
- `templates/next/app/globals.css`
- `templates/react/src/style.css`
- `templates/solid/src/style.css`
- `templates/svelte/src/style.css`
- `templates/vue/src/style.css`

Current drift to fix: Vite copies have an extra `.answer.ok` green rule; default/next lack it; some files miss a final newline. Pick one minimal canonical version: keep only `.answer.bad { color: #b00020; }` (no `.answer.ok` green), no dark tokens/card styles, and make all six files identical with a trailing newline. For `examples/hello/public/style.css`, align its `.answer`/`.answer.bad` colours and spacing with the same minimal palette, keeping `.answers` layout. For `examples/vite/src/style.css`, keep only its minimal `#out` and button-specific extras beyond canonical. Do not touch `templates/wrap/public/style.css`.

## Part 2: render screenshots for main-agent visual audit

Render PNG screenshots (about 1024x700, white page visible) with headless Chrome for:
- templates/default, react, next, svelte, vue, solid
- examples/hello, examples/vite

Use scratch copies under `.sweep-tmp/css-shots/` only; clean build servers/processes before returning. For Vite/Next templates, install and build in a scratch copy and serve or open the built page; inject a tiny `window.crust` stub into the rendered page if needed so the answer line shows (`ready` Promise, `invoke` resolving `hello`, `baseUrl`). Never launch the crust desktop app or `crust dev`; only build/static serve/headless Chrome. Save final PNGs in `.sweep-tmp/css-shots/` with clear names and report their absolute paths. Keep `.sweep-tmp/css-shots/` in place for the coordinator to read; do not put screenshots in `~/Documents/Screenshots` or `~/dev/rdm`.

## Files you own

- the eight stylesheets listed above
- `.sweep-tmp/css-shots/**` (scratch + PNGs)
- `docs/plan/scaffold-followups-2026-12-31/reports/css-render.md` (your report)

Report stylesheet changes, exact render commands, PNG paths, any build errors, and anything unverified.
