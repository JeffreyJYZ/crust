# Report: minimal CSS for Vite framework templates

Replaced the 117-line dark/light token + card stylesheet in all four Vite framework
templates with the canonical minimal stylesheet from
`docs/plan/scaffold-followups-2026-12-31/briefs/minimal-css-shared.md`.

Files changed:
- `templates/react/src/style.css`
- `templates/solid/src/style.css`
- `templates/svelte/src/style.css`
- `templates/vue/src/style.css`

Markup (`main.tsx`, `App.tsx`, `App.svelte`, `App.vue`) left unchanged: no inline style
objects present, classes/IDs/aria-live/behavior preserved. Added minimal `.answer.ok` and
`.answer.bad` colour rules (green / `#b00020`) so status stays legible. No tests run (CSS-only).
