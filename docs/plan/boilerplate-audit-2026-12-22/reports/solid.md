# Lane solid: Solid 2 scaffold audit

## Files audited

- templates/solid/src/App.tsx
- templates/solid/src/main.tsx
- templates/solid/src/style.css (new)
- templates/solid/src/crust.d.ts
- templates/solid/index.html
- templates/solid/crust.config.ts
- templates/solid/vite.config.ts
- templates/solid/tsconfig.json
- templates/solid/package.json
- templates/solid/main.ts
- templates/solid/gitignore
- templates/solid/.github/workflows/release.yml

## Defects found

- Solid 2 style root cause: `src/App.tsx` passed camelCase keys (`minHeight`, `fontFamily`, `placeItems`, `borderRadius`, `letterSpacing`, `textTransform`, `fontWeight`, `boxSizing`, `lineHeight`) in `style={...}` objects. Solid 2's `style()` calls `node.style.setProperty(name, value)`, which expects hyphenated CSS names, so those properties were silently ignored. Evidence: the screenshot described in the brief (serif text at top left, dark `main` only as tall as content, white below, no card radius, no uppercase eyebrow). The code also carried a stale comment claiming Solid 2 CSS types reject bare numbers, and a `colors`/`mono`/`sans`/`matchMedia` one-time theme.
- `src/main.tsx` set `document.body.style.margin = "0"` instead of using CSS.
- `index.html` hardcoded `lang="en" dir="ltr"` while runtime code binds the locale.
- No shared CSS file existed for the solid scaffold.

## Fixes applied

- Added `src/style.css` with the canonical shared tokens and card classes, imported from `src/main.tsx`.
- `src/main.tsx`: removed `document.body.style.margin = "0"`; kept locale `lang`/`dir` binding, `render(() => <App />, container)`, the `solid: index.html has no #root element` error, and the Solid 2 renderer comment; added `import "./style.css"`.
- `src/App.tsx`: removed `colors`/`mono`/`sans` objects, `matchMedia`, and every `style={...}` object. Now uses `class="card"`, `<p class="eyebrow">crust + solid</p>`, `<h1>Window, bridge, handler.</h1>`, the Vite lede, and an answer `<p>` with class `answer` plus `ok`/`bad` based on signal state. Kept `createSignal`, `onSettled`, the `window.crust.ready` then `invoke<string>("greet", { name: "solid" })` flow, `alive` cleanup, `shown`, and `aria-live="polite"`. Kept the `onSettled`/`ready` comment; removed the stale Solid CSS-types comment.
- `index.html`: removed hardcoded `lang="en" dir="ltr"`; kept `id="root"` and script entry.
- Audited `src/crust.d.ts`, `crust.config.ts`, `vite.config.ts`, `tsconfig.json`, `package.json`, `main.ts`, `gitignore`, and `release.yml`: no version or script changes needed; formatting and tokens consistent.

## Unverified items

- Did not run `bun --bun ./node_modules/.bin/vite build` because the template has no installed dependencies in this checkout; the coordinator should render/build a scratch copy to confirm the Solid 2 JSX and CSS compile. No app was launched.