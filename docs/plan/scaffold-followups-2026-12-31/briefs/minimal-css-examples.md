# Lane: minimal CSS for hello and vite examples

Repo: `/Users/jyz/dev/crust`, branch `fix/scaffold-followups`. Load the crust skill first if available.

DO NOT WASTE TURNS: do as much as possible in one turn/response - batch every independent call, chain dependent steps, never yield between them.
Search rule: never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
No background shells. No GUI or focus launches. Do not run the full gate.
Use `bun`, never npm. Never use blocked commands (`grep`, `find`, `sed`, `du`, shell `read`, `|| true`). Use `rg`/`fd`/read tool instead.
Tabs, 4 wide, line length <=100, files <=200 lines, no em dashes.

Read `docs/plan/scaffold-followups-2026-12-31/briefs/minimal-css-shared.md` and apply its canonical stylesheet to:
- `examples/hello/public/style.css` (keep `.answers` rules from canonical; remove card/panel/dark tokens)
- `examples/vite/src/style.css` (keep minimal page-specific rules for the button/pre or `#out` area, using the same black/white palette)

Check markup (`examples/hello/public/index.html`, `examples/hello/public/app.js`, `examples/vite/index.html`, `examples/vite/src/main.*`) for behavior, text, IDs and classes; keep them unchanged and remove only dead style rules. No inline styles or dark-mode token block. Do not touch templates. Report files changed.

Write report to `docs/plan/scaffold-followups-2026-12-31/reports/minimal-css-examples.md`.
