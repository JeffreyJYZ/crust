# Boilerplate audit and uniform templates

Repository: `/Users/jyz/dev/crust`, branch `fix/boilerplate-audit`. Read `/Users/jyz/dev/crust/AGENTS.md` first.

Goal: audit every boilerplate output crust writes for a user and make the default pages clean, simple and uniform across every scaffold. The bar is not "insanely beautiful"; it is "not clearly bad and uniform across templates". Fix visual defects, inconsistent layout/theme, broken styles, unformatted code, stale file lists and missing ignore entries.

## Known audit findings (verify and fix in your lane)

- `templates/solid`: `src/App.tsx` passes camelCase keys in Solid 2 style objects. Solid 2's `style()` calls `node.style.setProperty(name, value)`, which expects hyphenated CSS names, so `minHeight`, `fontFamily`, `placeItems`, `borderRadius`, `letterSpacing`, `textTransform`, `fontWeight`, `boxSizing`, `lineHeight` are silently ignored. The rendered page is unstyled serif text at top left with a white area below the dark `main`, exactly the screenshot the user reported. Moving to a real CSS file fixes the root cause.
- `templates/svelte` and `templates/vue`: giant one-line inline style attributes/template literals exceed 100 characters (up to 227 chars) and are unformatted. Use class names and a real CSS file.
- `templates/default`: bare centered monospace text, no card, dark only; inconsistent with React/Svelte/Vue/Solid card.
- `templates/next`: bare centered monospace text with default blue underlined links, no card, inconsistent with the Vite scaffolds; `app/layout.tsx` and pages use long inline style objects.
- `templates/react`: card design is good but styles live in large JS objects with one-time `matchMedia`; use the shared CSS file.
- `templates/default/gitignore` and `templates/wrap/gitignore`: missing `.crust/` (other templates include it).
- `templates/react/index.html`, `templates/svelte/index.html`, `templates/vue/index.html`, `templates/solid/index.html`: hardcoded `lang="en" dir="ltr"` while runtime code binds the locale; remove the hardcoded values. Check `src/plugins/i18n-template.test.ts` if you touch this.
- `examples/hello`: uses the old bare plain style, has no light mode/card, and its `public/app.js` does not bind `lang`/`dir` while `templates/default/public/app.js` does.
- `examples/vite`: inline dark-only style, and `crust.config.ts` has one-line object literals.
- `templates/wrap`: lacks `.github/workflows/release.yml` while every `crust init` scaffold ships it; audit chrome formatting, `.gitignore`, and docs `site/app/docs/guides/wrap/page.mdx` file table.
- `templates/default` and `templates/next` need the same card layout and CSS variables as the Vite templates.

## Shared visual contract

Use the same CSS tokens and card layout in every page template. Copy this stylesheet exactly (the lane may add small template-specific rules below it if needed, but keep the tokens and card classes identical):

```css
:root {
	color-scheme: dark light;
	--bg: #0e0f11;
	--panel: #17191c;
	--line: #25292e;
	--text: #e8eaed;
	--muted: #9aa0a6;
	--ok: #9ece6a;
	--bad: #f7768e;
	--link: #7aa2f7;
}

@media (prefers-color-scheme: light) {
	:root {
		--bg: #fafafa;
		--panel: #ffffff;
		--line: #e2e4e8;
		--text: #1b1d21;
		--muted: #5f646c;
		--ok: #3f7a1f;
		--bad: #b4232f;
		--link: #2f5fb3;
	}
}

* {
	box-sizing: border-box;
}

body {
	margin: 0;
	min-height: 100vh;
	display: grid;
	place-items: center;
	padding: 32px 24px;
	background: var(--bg);
	color: var(--text);
	font-family: system-ui, -apple-system, "SF Pro Text", sans-serif;
	font-size: 15px;
	line-height: 1.55;
}

.card {
	width: min(560px, 100%);
	padding: 32px;
	border: 1px solid var(--line);
	border-radius: 14px;
	background: var(--panel);
}

.eyebrow {
	margin: 0 0 10px;
	color: var(--muted);
	font-size: 11px;
	font-weight: 600;
	letter-spacing: 0.14em;
	text-transform: uppercase;
}

h1 {
	margin: 0 0 12px;
	font-size: 26px;
	letter-spacing: -0.02em;
}

.lede {
	margin: 0 0 22px;
	color: var(--muted);
}

.answers {
	display: grid;
	gap: 10px;
}

.answer {
	margin: 0;
	padding: 14px 16px;
	border: 1px solid var(--line);
	border-radius: 9px;
	background: var(--bg);
	color: var(--muted);
	font-family: ui-monospace, "SF Mono", SFMono-Regular, monospace;
	font-size: 13px;
}

.answer.ok {
	color: var(--ok);
}

.answer.bad {
	color: var(--bad);
}

.status {
	margin: 12px 0 0;
	color: var(--muted);
	font-size: 12px;
}

.link {
	display: inline-block;
	margin-top: 14px;
	color: var(--link);
	font-size: 13px;
	text-decoration: none;
}

.link:hover {
	text-decoration: underline;
}
```

Card markup and classes:

- Root card element: `<main class="card">` (React/Next use `className="card"`, Solid uses `class="card"`).
- Eyebrow: `<p class="eyebrow">crust + <framework></p>`.
- Heading: `<h1>Window, bridge, handler.</h1>` for every scaffold page. Keep `Hello crust` on `examples/hello` and `about {{name_text}}` on Next's about page.
- Lede: one short sentence per template explaining how the page is served, then "The line below is the backend's answer.".
- Answer box: `<p class="answer" ...>` with `ok` or `bad` added when resolved; `aria-live="polite"`.
- Status/link: `.status` for status lines; `.link` for Next links.
- `examples/hello`: use `<div class="answers">` around `#answer` and `#plugin` boxes.
- Plain scaffold: eyebrow `crust + plain`, lede "This page is served by the bridge from public/. The line below is the backend's answer.".
- Next: eyebrow `crust + next`, lede "This page is a Next.js static export, embedded in the app bundle, and served by the bridge. The line below is the backend's answer.". Keep the `no bridge` status behavior in `next dev`.
- Vite React/Svelte/Vue/Solid: eyebrow `crust + <framework>`, lede "This page was built by Vite, embedded in the app bundle, and served by the bridge. The line below is the backend's answer.".
- `examples/vite`: eyebrow `crust + vite`, lede "This page is served by Vite through crust/vite. The button below calls the backend.", keep `#go` button and `#out` pre/box.
- `examples/hello`: eyebrow `crust + hello`, h1 `Hello crust`, lede "This page is served by the bridge from public/. Both lines below come from the backend.".

File placement for the shared CSS:

- `templates/default/public/style.css` (existing file)
- `templates/react/src/style.css` (new, imported in `src/main.tsx`)
- `templates/next/app/globals.css` (new, imported in `app/layout.tsx`)
- `templates/svelte/src/style.css` (new, imported in `src/main.ts`)
- `templates/vue/src/style.css` (new, imported in `src/main.ts`)
- `templates/solid/src/style.css` (new, imported in `src/main.tsx`)
- `examples/hello/public/style.css` (existing file)
- `examples/vite/src/style.css` (new, imported in `src/main.js`)

Remove all inline style objects/attributes from the template page components when the CSS file replaces them. Keep behavior, tokens, IDs (`#answer`, `#plugin`, `#status`, `#go`, `#out`, `#root`, `#app`), locale binding, and `window.crust` calls working. Keep existing comments that name real traps (RTL binding order, Solid `onSettled`/`ready`, Next `about.html`, wrap script order). Do not add new comments that merely restate code.

## Shared lane rules

- DO NOT WASTE TURNS: do as much as possible in one turn/response, batch every independent call, chain dependent steps, never yield between them.
- Never run `rg`/`fd`/`find`/`grep` without an explicit path; never scan from `/`, `~` or a repo root.
- Never use `sed`; use `read` or `sd`. Never use `grep`/`find`; use `rg`/`fd`. Never use a bare `true` command.
- Never use `read` as a shell loop variable; `read` is blocked in agent shells.
- No background shells of any kind; run targeted foreground checks only. Never start a CI watch. Never ask a human.
- Never use `agent-desktop`, move a cursor, synthesize input, or take GUI focus. Do not launch GUI apps. A headless browser check is allowed only if needed and must not take focus.
- Do not run the full crust gate; targeted foreground checks are fine; the coordinator runs the full gate.
- Do not commit or push; the coordinator stages explicit paths and runs the gate.
- One writer per file. Only edit files assigned to your lane. Do not edit another lane's files, briefs or reports.
- Reports and briefs are archives: never edit an existing report or brief. Write only your own report path named in your brief.
- No em dash in files, commits, PR text, report text or comments; use comma, colon or full stop.
- Every generated file is code the user will copy: expand every object literal with two or more properties one property per line (including nested literals and JSX style objects), keep lines 100 characters or fewer, and keep files at or under 200 lines.
- Keep template tokens `{{name_text}}`, `{{name_html}}`, `{{package}}`, `{{crust_dep}}`, `{{origin}}`, `{{url_text}}`, `{{icon_line}}`, `{{browser_tail}}`, `{{capabilities}}`, `{{grant_names}}` intact.
- Do not add dependencies. Keep package versions and scripts as they are unless a fix requires otherwise.
- Report every file audited, every defect found, every change made, and any item left unverified in your report file and final message. Do not claim a visual fix is verified unless you built/rendered it or state clearly that the coordinator must render it.
