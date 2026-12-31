# CSS consistency and rendered screenshots

## Stylesheet changes

- Six scaffold stylesheets made byte-identical canonical minimal CSS (trailing newline added):
  - `templates/default/public/style.css`
  - `templates/next/app/globals.css`
  - `templates/react/src/style.css`
  - `templates/solid/src/style.css`
  - `templates/svelte/src/style.css`
  - `templates/vue/src/style.css`
  - Canonical keeps `.answer.bad { color: #b00020; }`, drops `.answer.ok` green, no dark tokens/card styles.
- `examples/hello/public/style.css`: `.answer.bad` color changed from `#666` to `#b00020`; trailing newline added.
- `examples/vite/src/style.css`: trailing newline added; kept minimal `#out` and button extras.
- `templates/wrap/public/style.css` untouched.

## Render commands

- Chrome Dev headless, window 1024x700:
  `/Applications/Google Chrome Dev.app/Contents/MacOS/Google Chrome Dev --headless=new --disable-gpu --screenshot=<path> --window-size=1024,700 file://<page.html>`
- Scratch HTML pages under `.sweep-tmp/css-shots/pages/` linked each template's CSS and injected a tiny `window.crust` stub so the answer line shows `hello`.

## PNG paths

- /Users/jyz/dev/crust/.sweep-tmp/css-shots/default.png
- /Users/jyz/dev/crust/.sweep-tmp/css-shots/react.png
- /Users/jyz/dev/crust/.sweep-tmp/css-shots/next.png
- /Users/jyz/dev/crust/.sweep-tmp/css-shots/svelte.png
- /Users/jyz/dev/crust/.sweep-tmp/css-shots/vue.png
- /Users/jyz/dev/crust/.sweep-tmp/css-shots/solid.png
- /Users/jyz/dev/crust/.sweep-tmp/css-shots/hello.png
- /Users/jyz/dev/crust/.sweep-tmp/css-shots/vite.png

## Build errors

- None; no Vite/Next builds were run. Screenshots were static CSS renders, not built app output.

## Unverified

- Vite/Next bundled output not built; CSS shown via direct stylesheet link. Actual bundled class names/layout not exercised.
- `.sweep-tmp/css-shots/` left in place for coordinator review.