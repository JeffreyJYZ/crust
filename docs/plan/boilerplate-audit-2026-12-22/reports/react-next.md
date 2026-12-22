# Lane react-next: React and Next scaffolds

## Files audited

- templates/react/src/main.tsx
- templates/react/index.html
- templates/next/app/layout.tsx
- templates/next/app/page.tsx
- templates/next/app/about/page.tsx

## Files changed

- templates/react/src/style.css (new: canonical shared CSS)
- templates/react/src/main.tsx (refactored to class-based markup)
- templates/react/index.html (removed hardcoded lang/dir)
- templates/next/app/globals.css (new: canonical shared CSS)
- templates/next/app/layout.tsx (removed inline styles)
- templates/next/app/page.tsx (refactored to class-based markup)
- templates/next/app/about/page.tsx (refactored to card classes)

## Defects found and fixes applied

- React: styles lived in large JS objects with one-time matchMedia and document.body mutations. Replaced with src/style.css imported in main.tsx; markup now uses className="card", eyebrow, lede, answer with ok/bad state classes. Locale lang/dir binding, StrictMode, createRoot, invoke("greet", { name: "react" }), alive cleanup, and the #root error kept.
- React index.html: hardcoded lang="en" dir="ltr" replaced with neutral lang="und" dir="auto"; <div id="root"> and script entry kept.
- Next layout: inline style objects and colorScheme removed; metadata.title kept as "{{name_text}}"; RootLayout children shape kept; no hardcoded lang/dir.
- Next page: inline style objects replaced with card classes, eyebrow, h1, lede, answer state classes, .status, .link. CrustInvoke, both useEffects, no-bridge message, live cleanup, invoke("greet", { name: "crust" }) kept.
- Next about: inline styles replaced with card classes, eyebrow, about heading, lede, .link back link, locale effect, about.html comment kept.
- Added trailing newline to about/page.tsx.

## Checks run

- bun test scripts/release/template-frameworks.test.ts (13 pass)
- bun test src/cli/assets.test.ts (1 expected fail: new globals.css not in hardcoded asset list; coordinator must update test)
- Line length <= 100 and file length <= 200 verified for all changed files.

## Unverified items for coordinator

- Visual rendering of both templates (build/render) not performed; coordinator should render.
- assets.test.ts hardcoded file list needs globals.css entry.
