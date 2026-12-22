# Lane plain: default scaffold and examples

Read `/Users/jyz/dev/crust/docs/plan/boilerplate-audit-2026-12-22/briefs/shared.md` first. Follow every rule there.

Own only:
- `templates/default/**`
- `examples/hello/**`
- `examples/vite/**`

Do not edit tests, docs, other templates, briefs or other reports.

Audit every file in your scope and fix every defect against the shared visual contract:
1. `templates/default/public/index.html` and `public/style.css`: replace the bare monospace centered page with the shared card layout and canonical CSS. Eyebrow `crust + plain`, h1 `Window, bridge, handler.`, lede "This page is served by the bridge from public/. The line below is the backend's answer." Keep `#answer` and `#status` IDs and existing `window.crust.invoke("greet", { name: "crust" })` behavior, locale binding and `aria-live`. Add `ok`/`bad` classes on `#answer` in `public/app.js` for success/failure. Keep `{{name_html}}` in `<title>`, keep `{{name_text}}`/`{{package}}` tokens in config/package untouched.
2. `templates/default/gitignore`: add `.crust/` in the same order as the other templates (`node_modules/`, `dist/`, `*.app`, `.crust/`, `.DS_Store`).
3. `examples/hello/**`: audit every file. Use the shared card CSS and markup, keeping `#answer`, `#plugin`, `#status`, title `Hello crust`, h1 `Hello crust`, eyebrow `crust + hello`, and the two backend/plugin invoke calls. Put `#answer` and `#plugin` in `<div class="answers">`. Add the same locale `lang`/`dir` binding that `templates/default/public/app.js` has to `examples/hello/public/app.js` (this is a known missed defect). Add `ok`/`bad` classes to both answer elements. Keep the existing explanatory HTML comment about external files if it still names a real trap, or remove it if it is stale.
4. `examples/vite/**`: audit every file. Use the shared card tokens and layout, with eyebrow `crust + vite`, h1 `Window, bridge, handler.`, lede "This page is served by Vite through crust/vite. The button below calls the backend.", keep `#go` button and `#out` pre box and existing bridge invoke behavior. Put the canonical CSS in `examples/vite/src/style.css` and import it from `src/main.js`; remove the inline `<style>` block from `index.html`; add small button/pre rules below the canonical CSS if needed, using the same tokens and light/dark. Remove the hardcoded `lang="en"` and bind locale in `main.js` if you add runtime binding, or keep the document semantics accurate. Expand every object literal with two or more properties in `examples/vite/crust.config.ts` and `vite.config.ts` to one property per line, and keep lines <=100 chars. Preserve comments that name real traps (the bridge origin/port pin, the dev URL note).

Write a concise audit report to `docs/plan/boilerplate-audit-2026-12-22/reports/plain.md` listing every file audited, defects found, fixes applied, and anything the coordinator must verify by rendering. Run targeted foreground checks only; do not run the full gate, do not commit or push. In your final message list changed files and checks run.
