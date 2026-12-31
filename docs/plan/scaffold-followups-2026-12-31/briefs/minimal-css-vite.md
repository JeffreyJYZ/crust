# Lane: minimal CSS for Vite framework templates

Repo: `/Users/jyz/dev/crust`, branch `fix/scaffold-followups`. Load the crust skill first if available.

DO NOT WASTE TURNS: do as much as possible in one turn/response - batch every independent call, chain dependent steps, never yield between them.
Search rule: never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
No background shells. No GUI or focus launches. Do not run the full gate.
Use `bun`, never npm. Never use blocked commands (`grep`, `find`, `sed`, `du`, shell `read`, `|| true`). Use `rg`/`fd`/read tool instead.
Tabs, 4 wide, line length <=100, files <=200 lines, no em dashes.

Read `docs/plan/scaffold-followups-2026-12-31/briefs/minimal-css-shared.md` and apply its canonical stylesheet to:
- `templates/react/src/style.css`
- `templates/solid/src/style.css`
- `templates/svelte/src/style.css`
- `templates/vue/src/style.css`

Replace each 117-line token/card stylesheet with the minimal canonical CSS. Check each component's markup (`templates/react/src/main.tsx`, `templates/solid/src/App.tsx`, `templates/svelte/src/App.svelte`, `templates/vue/src/App.vue`): keep behavior, text, IDs/aria attributes and class names; remove inline style objects if any exist (Solid currently uses classes and must stay that way). If `.bad` needs a colour, keep it minimal (e.g. `#b00020`); do not add panels, shadows or dark mode. Do not touch other templates or examples. No tests needed beyond a syntax/build sanity reading; report files changed.

Write report to `docs/plan/scaffold-followups-2026-12-31/reports/minimal-css-vite.md`.
