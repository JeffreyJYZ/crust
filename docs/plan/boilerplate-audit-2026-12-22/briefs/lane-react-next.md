# Lane react-next: React and Next scaffolds

Read `/Users/jyz/dev/crust/docs/plan/boilerplate-audit-2026-12-22/briefs/shared.md` first. Follow every rule there.

Own only:
- `templates/react/**`
- `templates/next/**`

Do not edit tests, docs, other templates, briefs or other reports.

Audit every file in your scope and fix every defect against the shared visual contract:
1. `templates/react`: add `src/style.css` with the canonical CSS, imported from `src/main.tsx`. Refactor `src/main.tsx` to use `className="card"`, `eyebrow`, `lede`, `answer` with `ok`/`bad` state classes, and remove the large inline color/style objects, `matchMedia`, and `document.body` mutations. Keep the locale `lang`/`dir` binding, `StrictMode`, `createRoot`, `invoke("greet", { name: "react" })`, the `alive` cleanup, and the `react: index.html has no #root element` error. Keep eyebrow `crust + react`, h1 `Window, bridge, handler.`, and the Vite lede from the shared brief. Remove hardcoded `lang="en" dir="ltr"` from `index.html`; keep `<div id="root">` and the script entry.
2. `templates/next`: add `app/globals.css` with the canonical CSS, imported from `app/layout.tsx`. Refactor `app/layout.tsx` to remove the inline `style` objects and `colorScheme` inline style; keep `metadata.title = "{{name_text}}"`, the `RootLayout` children shape, and no hardcoded `lang`/`dir`. Refactor `app/page.tsx` to use `className="card"`, eyebrow `crust + next`, h1 `Window, bridge, handler.`, the Next lede from the shared brief, `answer` state classes, `.status`, and a `.link` for `another page →`; keep the `CrustInvoke` declaration, both `useEffect`s, the `no bridge` message in `next dev`, the `live` cleanup, and `invoke("greet", { name: "crust" })`. Refactor `app/about/page.tsx` to the same card classes, eyebrow `crust + next`, heading `about {"{{name_text}}"}`, the existing about lede, `.link` back link, the locale effect, and the `about.html` comment the test asserts. Keep `{{name_text}}` tokens and all formatting rules (expanded objects, lines <=100 chars). Remove any trailing-newline defect.

Write a concise audit report to `docs/plan/boilerplate-audit-2026-12-22/reports/react-next.md` listing every file audited, defects found, fixes applied, and anything the coordinator must verify by building/rendering. Run targeted foreground checks only; do not run the full gate, do not commit or push. In your final message list changed files and checks run.
