# Lane solid: Solid 2 scaffold

Read `/Users/jyz/dev/crust/docs/plan/boilerplate-audit-2026-12-22/briefs/shared.md` first. Follow every rule there.

Own only:
- `templates/solid/**`

Do not edit tests, docs, other templates, briefs or other reports.

Known root cause to verify and fix: Solid 2's `style()` runtime calls `node.style.setProperty(name, value)` and its `CSSProperties` uses hyphenated names. The current `src/App.tsx` passes camelCase keys such as `minHeight`, `fontFamily`, `placeItems`, `borderRadius`, `letterSpacing`, `textTransform`, `fontWeight`, `boxSizing`, `lineHeight`. They are silently ignored, which produces the user's screenshot: serif text at top left, dark `main` only as tall as its content, white below, no card radius, no uppercase eyebrow. Do not fix this by only changing keys if a real CSS file is cleaner; the shared contract requires `src/style.css`.

Audit every file in scope and fix every defect against the shared visual contract:
1. Add `src/style.css` with the canonical CSS and import it from `src/main.tsx`. Remove `document.body.style.margin = "0"` from `main.tsx`; keep the locale `lang`/`dir` binding, `render(() => <App />, container)`, the `solid: index.html has no #root element` error, and the Solid 2 renderer comment.
2. `src/App.tsx`: remove the `colors`/`mono`/`sans` objects, `matchMedia`, and every `style={...}` object. Use `class="card"` (Solid uses `class`), `<p class="eyebrow">crust + solid</p>`, `<h1>Window, bridge, handler.</h1>`, the Vite lede, and an answer `<p>` with `class` `answer` plus `ok`/`bad` based on the signal state. Keep `createSignal`, `onSettled`, the `window.crust.ready` then `invoke<string>("greet", { name: "solid" })` flow, `alive` cleanup, `shown`, and `aria-live="polite"`. Keep the comment about `onSettled`/`ready` if it still names a real trap; remove the old Solid CSS-types comment if it no longer applies.
3. Remove hardcoded `lang="en" dir="ltr"` from `index.html`; keep `id="root"` and script entry. Audit `src/crust.d.ts`, `crust.config.ts`, `vite.config.ts`, `tsconfig.json`, `package.json`, `main.ts`, `gitignore` for formatting, tokens, and consistency; do not change package versions or scripts.
4. If you can verify in a scratch copy without GUI/focus, run `bun --bun ./node_modules/.bin/vite build` foreground in a temp copy or note that the coordinator will render it. Do not launch the app.

Write a concise audit report to `docs/plan/boilerplate-audit-2026-12-22/reports/solid.md` listing every file audited, defects found including the Solid 2 style root cause with evidence, fixes applied, and anything the coordinator must verify. Run targeted foreground checks only; do not run the full gate, do not commit or push. In your final message list changed files and checks run.
