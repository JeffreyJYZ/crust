# Lane plain: default scaffold and examples

## Files audited

- templates/default/crust.config.ts
- templates/default/gitignore
- templates/default/main.ts
- templates/default/package.json
- templates/default/public/app.js
- templates/default/public/index.html
- templates/default/public/style.css
- examples/hello/crust.config.ts
- examples/hello/main.ts
- examples/hello/public/app.js
- examples/hello/public/index.html
- examples/hello/public/style.css
- examples/vite/crust.config.ts
- examples/vite/index.html
- examples/vite/src/main.js
- examples/vite/src/main.ts
- examples/vite/vite.config.ts

## Defects found and fixes applied

- templates/default/public/style.css: replaced bare monospace dark-only CSS with canonical shared tokens and card classes; body layout changed to flex centering per correction.
- templates/default/public/index.html: replaced bare centered page with card markup; eyebrow `crust + plain`, h1 `Window, bridge, handler.`, lede, `#answer`/`#status` with `.answer`/`.status`, aria-live kept.
- templates/default/public/app.js: added `ok`/`bad` classes on `#answer`; kept locale binding.
- templates/default/gitignore: added `.crust/` in shared order.
- examples/hello/public/style.css: replaced old bare CSS with canonical shared CSS; body layout changed to flex centering.
- examples/hello/public/index.html: card markup, eyebrow `crust + hello`, h1 `Hello crust`, lede, `#answer` and `#plugin` inside `<div class="answers">`, kept external-files comment.
- examples/hello/public/app.js: added locale `lang`/`dir` binding, added `ok`/`bad` classes to both answer elements.
- examples/vite/index.html: removed inline `<style>` and hardcoded `lang="en"`; card markup with eyebrow `crust + vite`, h1, lede; kept `#go` button and `#out` pre.
- examples/vite/src/style.css: new file with canonical CSS plus `#go`/`#out` rules using shared tokens; body layout changed to flex centering.
- examples/vite/src/main.js: imported `./style.css`, added locale binding, kept bridge invoke behavior.
- examples/vite/crust.config.ts: expanded object literals to one property per line.
- examples/vite/vite.config.ts: expanded object literals to one property per line.

## Unverified items

- Visual rendering of the three pages must be checked by the coordinator; no GUI launch was performed.
- `bun run check:lines` passed; `bunx biome check` on changed files passed; no line over 100 chars.