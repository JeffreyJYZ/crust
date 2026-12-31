# Shared spec: minimal scaffold CSS

Goal: scaffold pages should look minimal and clean: white background, near-black text, system sans font, generous spacing, plain black button that inverts on hover. No dark-mode token block, no `prefers-color-scheme` media query, no card panel/border/shadow, no small uppercase eyebrow styling. Keep it tiny (about 45-60 lines), readable, tabs 4 wide.

Use this canonical stylesheet as the base for every scaffold page:

```css
* {
	box-sizing: border-box;
}

body {
	margin: 0;
	padding: 32px 24px;
	background: #fff;
	color: #111;
	font-family: system-ui, -apple-system, "SF Pro Text", sans-serif;
	font-size: 16px;
	line-height: 1.5;
}

main {
	max-width: 560px;
	margin: 0 auto;
}

#root,
#app {
	display: contents;
}

h1 {
	margin: 0 0 12px;
	font-size: 32px;
	line-height: 1.2;
}

p {
	margin: 0 0 12px;
}

.eyebrow {
	color: #666;
	font-size: 14px;
}

.answer {
	font-family: ui-monospace, "SF Mono", SFMono-Regular, monospace;
}

.status {
	color: #666;
	font-size: 14px;
}

.answers {
	display: grid;
	gap: 8px;
	margin-bottom: 12px;
}

button {
	padding: 8px 16px;
	border: 1px solid #111;
	border-radius: 4px;
	background: #111;
	color: #fff;
	font: inherit;
	cursor: pointer;
}

button:hover {
	background: #fff;
	color: #111;
}

.link {
	color: #111;
}
```

Keep existing class names in markup (`.card` may remain in markup with no rule, or drop the class from markup only if safe; keep content, IDs, aria-live and behavior unchanged). Add only tiny page-specific rules where needed, for example button layout or a pre/out box. No inline JS style objects. Do not touch `templates/wrap/public/style.css` (functional toolbar chrome with its own test).
